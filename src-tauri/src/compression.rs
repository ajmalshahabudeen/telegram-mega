use std::fs::{self, File};
use std::io::{self, BufReader, BufWriter, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use sha2::{Digest, Sha256};

const STREAM_BUFFER_BYTES: usize = 1024 * 1024; // 1 MiB constant memory footprint

#[derive(Debug, Clone)]
pub struct GeneratedChunk {
    pub index: usize,
    pub path: PathBuf,
    pub file_name: String,
    pub compressed_size: u64,
    pub sha256: String,
}

#[derive(Debug, Clone)]
pub struct SplitCompressOutput {
    pub original_size: u64,
    pub total_compressed_size: u64,
    pub source_sha256: String,
    pub chunks: Vec<GeneratedChunk>,
}

/// Streams `source_path` through Zstd compression directly onto filesystem
/// chunks capped at `max_chunk_bytes` (e.g. 1900 MiB = ~1.9 GB) without loading
/// the file into RAM.
pub async fn compress_and_split_file<F>(
    source_path: PathBuf,
    staging_dir: PathBuf,
    base_name: String,
    max_chunk_bytes: u64,
    compression_level: i32,
    cancel: Arc<AtomicBool>,
    on_progress: F,
) -> Result<SplitCompressOutput, String>
where
    F: Fn(u64, u64, u64) + Send + Sync + 'static,
{
    tokio::task::spawn_blocking(move || {
        fs::create_dir_all(&staging_dir)
            .map_err(|e| format!("Failed to create staging directory: {e}"))?;

        let source_file =
            File::open(&source_path).map_err(|e| format!("Failed to open source file: {e}"))?;
        let original_size = source_file
            .metadata()
            .map_err(|e| format!("Failed to inspect source file metadata: {e}"))?
            .len();

        let mut reader = BufReader::with_capacity(STREAM_BUFFER_BYTES, source_file);
        let mut source_hasher = Sha256::new();
        let mut splitter = SplittingDiskWriter::new(
            staging_dir,
            base_name,
            max_chunk_bytes.max(1024 * 1024),
        )?;

        {
            let mut encoder = zstd::stream::write::Encoder::new(&mut splitter, compression_level)
                .map_err(|e| format!("Failed to initialize Zstd encoder: {e}"))?;

            let mut buf = vec![0u8; STREAM_BUFFER_BYTES];
            let mut processed: u64 = 0;

            loop {
                if cancel.load(Ordering::Relaxed) {
                    return Err("Transfer cancelled".to_string());
                }

                let read_n = reader
                    .read(&mut buf)
                    .map_err(|e| format!("Failed reading source file: {e}"))?;
                if read_n == 0 {
                    break;
                }

                source_hasher.update(&buf[..read_n]);
                encoder
                    .write_all(&buf[..read_n])
                    .map_err(|e| format!("Failed compressing stream: {e}"))?;

                processed += read_n as u64;
                on_progress(processed, original_size, encoder.get_ref().total_written());
            }

            encoder
                .finish()
                .map_err(|e| format!("Failed finalizing Zstd stream: {e}"))?;
        }

        let (chunks, total_compressed_size) = splitter.finish()?;
        let source_sha256 = hex::encode(source_hasher.finalize());

        Ok(SplitCompressOutput {
            original_size,
            total_compressed_size,
            source_sha256,
            chunks,
        })
    })
    .await
    .map_err(|e| format!("Compression task failed: {e}"))?
}

struct SplittingDiskWriter {
    staging_dir: PathBuf,
    base_name: String,
    max_chunk_bytes: u64,
    current_index: usize,
    current_path: PathBuf,
    current_name: String,
    writer: Option<BufWriter<File>>,
    chunk_hasher: Sha256,
    current_written: u64,
    total_written: u64,
    completed: Vec<GeneratedChunk>,
}

impl SplittingDiskWriter {
    fn new(staging_dir: PathBuf, base_name: String, max_chunk_bytes: u64) -> Result<Self, String> {
        let mut writer = Self {
            staging_dir,
            base_name,
            max_chunk_bytes,
            current_index: 0,
            current_path: PathBuf::new(),
            current_name: String::new(),
            writer: None,
            chunk_hasher: Sha256::new(),
            current_written: 0,
            total_written: 0,
            completed: Vec::new(),
        };
        writer.open_next_chunk()?;
        Ok(writer)
    }

    fn total_written(&self) -> u64 {
        self.total_written
    }

    fn open_next_chunk(&mut self) -> Result<(), String> {
        let part_num = self.current_index + 1;
        let file_name = format!("{}.zst.part{:03}", self.base_name, part_num);
        let path = self.staging_dir.join(&file_name);
        let file = File::create(&path)
            .map_err(|e| format!("Failed to create chunk file {}: {e}", path.display()))?;
        self.current_path = path;
        self.current_name = file_name;
        self.writer = Some(BufWriter::with_capacity(STREAM_BUFFER_BYTES, file));
        self.chunk_hasher = Sha256::new();
        self.current_written = 0;
        Ok(())
    }

    fn seal_current_chunk(&mut self) -> Result<(), String> {
        if let Some(mut writer) = self.writer.take() {
            writer
                .flush()
                .map_err(|e| format!("Failed flushing chunk file: {e}"))?;
            let inner = writer
                .into_inner()
                .map_err(|e| format!("Failed finalizing chunk buffer: {e}"))?;
            inner
                .sync_data()
                .map_err(|e| format!("Failed syncing chunk file: {e}"))?;

            let digest = hex::encode(std::mem::take(&mut self.chunk_hasher).finalize());
            self.completed.push(GeneratedChunk {
                index: self.current_index,
                path: self.current_path.clone(),
                file_name: self.current_name.clone(),
                compressed_size: self.current_written,
                sha256: digest,
            });
            self.current_index += 1;
        }
        Ok(())
    }

    fn finish(mut self) -> Result<(Vec<GeneratedChunk>, u64), String> {
        self.seal_current_chunk()?;
        Ok((self.completed, self.total_written))
    }
}

impl Write for SplittingDiskWriter {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        if buf.is_empty() {
            return Ok(0);
        }
        if self.current_written >= self.max_chunk_bytes {
            self.seal_current_chunk().map_err(io::Error::other)?;
            self.open_next_chunk().map_err(io::Error::other)?;
        }

        let remaining = (self.max_chunk_bytes - self.current_written) as usize;
        let to_write = buf.len().min(remaining);
        let writer = self
            .writer
            .as_mut()
            .ok_or_else(|| io::Error::other("Missing chunk writer"))?;

        writer.write_all(&buf[..to_write])?;
        self.chunk_hasher.update(&buf[..to_write]);
        self.current_written += to_write as u64;
        self.total_written += to_write as u64;
        Ok(to_write)
    }

    fn flush(&mut self) -> io::Result<()> {
        if let Some(writer) = self.writer.as_mut() {
            writer.flush()?;
        }
        Ok(())
    }
}

/// Streams downloaded compressed chunk files sequentially from disk, verifies
/// each chunk's SHA-256 checksum, and decompresses straight to `dest_path`.
pub async fn decompress_and_join_chunks<F>(
    chunk_paths: Vec<(PathBuf, String)>,
    dest_path: PathBuf,
    expected_original_size: u64,
    expected_source_sha256: Option<String>,
    cancel: Arc<AtomicBool>,
    on_progress: F,
) -> Result<String, String>
where
    F: Fn(u64, u64) + Send + Sync + 'static,
{
    tokio::task::spawn_blocking(move || {
        if chunk_paths.is_empty() {
            return Err("No chunk files provided for decompression".to_string());
        }

        for (path, expected_hash) in &chunk_paths {
            if cancel.load(Ordering::Relaxed) {
                return Err("Transfer cancelled".to_string());
            }
            if !expected_hash.is_empty() {
                let actual_hash = hash_file_streaming(path)?;
                if actual_hash != *expected_hash {
                    return Err(format!(
                        "Chunk integrity mismatch for {}: expected {}, got {}",
                        path.display(),
                        expected_hash,
                        actual_hash
                    ));
                }
            }
        }

        if let Some(parent) = dest_path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create destination folder: {e}"))?;
        }

        let paths: Vec<PathBuf> = chunk_paths.into_iter().map(|(p, _)| p).collect();
        let multi_reader = MultiFileReader::new(paths)?;
        let mut decoder = zstd::stream::read::Decoder::new(BufReader::with_capacity(
            STREAM_BUFFER_BYTES,
            multi_reader,
        ))
        .map_err(|e| format!("Failed to initialize Zstd decoder: {e}"))?;

        let out_file = File::create(&dest_path)
            .map_err(|e| format!("Failed to create destination file: {e}"))?;
        let mut writer = BufWriter::with_capacity(STREAM_BUFFER_BYTES, out_file);
        let mut out_hasher = Sha256::new();
        let mut buf = vec![0u8; STREAM_BUFFER_BYTES];
        let mut written: u64 = 0;

        loop {
            if cancel.load(Ordering::Relaxed) {
                return Err("Transfer cancelled".to_string());
            }
            let read_n = decoder
                .read(&mut buf)
                .map_err(|e| format!("Failed decompressing chunk stream: {e}"))?;
            if read_n == 0 {
                break;
            }
            out_hasher.update(&buf[..read_n]);
            writer
                .write_all(&buf[..read_n])
                .map_err(|e| format!("Failed writing destination file: {e}"))?;
            written += read_n as u64;
            on_progress(written, expected_original_size.max(written));
        }

        writer
            .flush()
            .map_err(|e| format!("Failed flushing destination file: {e}"))?;
        writer
            .into_inner()
            .map_err(|e| format!("Failed finalizing destination file buffer: {e}"))?
            .sync_all()
            .map_err(|e| format!("Failed syncing destination file: {e}"))?;

        let actual_source_hash = hex::encode(out_hasher.finalize());
        if let Some(expected) = expected_source_sha256
            && !expected.is_empty()
            && actual_source_hash != expected
        {
            return Err(format!(
                "Reassembled file checksum mismatch: expected {expected}, got {actual_source_hash}"
            ));
        }

        Ok(actual_source_hash)
    })
    .await
    .map_err(|e| format!("Decompression task failed: {e}"))?
}

fn hash_file_streaming(path: &Path) -> Result<String, String> {
    let file =
        File::open(path).map_err(|e| format!("Failed to open {} for hashing: {e}", path.display()))?;
    let mut reader = BufReader::with_capacity(STREAM_BUFFER_BYTES, file);
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; STREAM_BUFFER_BYTES];
    loop {
        let n = reader
            .read(&mut buf)
            .map_err(|e| format!("Failed reading {} for hashing: {e}", path.display()))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hex::encode(hasher.finalize()))
}

struct MultiFileReader {
    paths: Vec<PathBuf>,
    index: usize,
    current: Option<File>,
}

impl MultiFileReader {
    fn new(paths: Vec<PathBuf>) -> Result<Self, String> {
        let mut reader = Self {
            paths,
            index: 0,
            current: None,
        };
        reader.open_next().map_err(|e| format!("Failed opening chunk: {e}"))?;
        Ok(reader)
    }

    fn open_next(&mut self) -> io::Result<bool> {
        if self.index >= self.paths.len() {
            self.current = None;
            return Ok(false);
        }
        let file = File::open(&self.paths[self.index])?;
        self.index += 1;
        self.current = Some(file);
        Ok(true)
    }
}

impl Read for MultiFileReader {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        loop {
            let Some(file) = self.current.as_mut() else {
                return Ok(0);
            };
            let n = file.read(buf)?;
            if n > 0 {
                return Ok(n);
            }
            if !self.open_next()? {
                return Ok(0);
            }
        }
    }
}
