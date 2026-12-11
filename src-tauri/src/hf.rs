use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use chrono::Utc;
use serde::Deserialize;
use tauri::AppHandle;
use tauri_plugin_http::reqwest;
use tauri_plugin_shell::ShellExt;
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tokio::sync::Mutex;
use uuid::Uuid;

use crate::db::AppDatabase;
use crate::models::{
    HfCacheSummary, HfCliStatus, HfJobRecord, HfQueueItemRecord, HfRepoFile, HfRepoScanResult,
    HfStorageEstimate, HfTokenSummary, WsEvent,
};
use crate::telegram::{TelegramManager, UploadProgressHook};
use crate::ws::WsHub;

const MAX_HTTP_ATTEMPTS: usize = 3;
const MAX_DOWNLOAD_RETRIES: u32 = 3;
const MAX_UPLOAD_RETRIES: u32 = 3;
const HF_NORMAL_BATCH_SIZE: usize = 12;

struct RunningJobHandle {
    cancel: Arc<AtomicBool>,
    active_child: Arc<Mutex<Option<CommandChild>>>,
}

pub struct HfManager {
    db: AppDatabase,
    ws: WsHub,
    telegram: Arc<TelegramManager>,
    http: reqwest::Client,
    running_jobs: Mutex<HashMap<String, Arc<RunningJobHandle>>>,
}

#[derive(Debug, Deserialize)]
struct HfWhoamiResponse {
    name: Option<String>,
}

#[derive(Debug, Deserialize)]
struct HfRepoInfoResponse {
    id: Option<String>,
    sha: Option<String>,
    #[serde(default)]
    private: bool,
    #[serde(default)]
    gated: serde_json::Value,
}

#[derive(Debug, Deserialize)]
struct HfTreeLfs {
    oid: Option<String>,
    size: Option<u64>,
}

#[derive(Debug, Deserialize)]
struct HfTreeEntry {
    #[serde(rename = "type")]
    entry_type: String,
    path: String,
    size: Option<u64>,
    oid: Option<String>,
    lfs: Option<HfTreeLfs>,
}

#[derive(Debug, Clone)]
struct ParsedRepoSpec {
    repo_id: String,
    repo_type: String,
    revision: Option<String>,
}

impl HfManager {
    pub fn new(db: AppDatabase, ws: WsHub, telegram: Arc<TelegramManager>) -> Arc<Self> {
        let http = reqwest::Client::builder()
            .user_agent("telegram-mega/0.1.0")
            .connect_timeout(Duration::from_secs(15))
            .timeout(Duration::from_secs(60))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        Arc::new(Self {
            db,
            ws,
            telegram,
            http,
            running_jobs: Mutex::new(HashMap::new()),
        })
    }

    pub fn get_token_summary(&self) -> Result<HfTokenSummary, String> {
        self.db.get_hf_token_summary()
    }

    pub async fn save_and_verify_token(&self, raw_token: String) -> Result<HfTokenSummary, String> {
        let token = raw_token.trim().to_string();
        if token.is_empty() {
            return Err("Enter your Hugging Face access token first.".to_string());
        }

        let bytes = self
            .get_with_retry("https://huggingface.co/api/whoami-v2", Some(&token))
            .await?;
        let whoami: HfWhoamiResponse = serde_json::from_slice(&bytes)
            .map_err(|e| format!("Failed parsing Hugging Face account response: {e}"))?;

        let summary = self
            .db
            .save_hf_credentials(&token, false, whoami.name.as_deref(), true)?;
        self.ws.emit(&WsEvent::HfTokenUpdated {
            summary: summary.clone(),
        });
        self.ws.emit_log(
            "info",
            format!(
                "Verified and saved Hugging Face token{}.",
                summary
                    .username
                    .as_deref()
                    .map(|u| format!(" (@{u})"))
                    .unwrap_or_default()
            ),
        );
        Ok(summary)
    }

    pub fn skip_token_setup(&self) -> Result<HfTokenSummary, String> {
        let summary = self.db.save_hf_credentials("", true, None, false)?;
        self.ws.emit(&WsEvent::HfTokenUpdated {
            summary: summary.clone(),
        });
        Ok(summary)
    }

    pub fn clear_token(&self) -> Result<HfTokenSummary, String> {
        let summary = self.db.clear_hf_credentials()?;
        self.ws.emit(&WsEvent::HfTokenUpdated {
            summary: summary.clone(),
        });
        Ok(summary)
    }

    pub async fn check_cli(&self, app: &AppHandle) -> HfCliStatus {
        for candidate in ["hf", "huggingface-cli"] {
            let mut cmd = app.shell().command(candidate);
            cmd = cmd.arg("version");
            if let Ok(output) = cmd.output().await
                && output.status.success()
            {
                let text = format!(
                    "{}{}",
                    String::from_utf8_lossy(&output.stdout),
                    String::from_utf8_lossy(&output.stderr)
                )
                .trim()
                .to_string();
                let supports_modern_cache = candidate == "hf"
                    && !text.contains("0.3")
                    && !text.contains("0.2");
                return HfCliStatus {
                    available: true,
                    executable: Some(candidate.to_string()),
                    version: Some(if text.is_empty() {
                        "installed".to_string()
                    } else {
                        text
                    }),
                    supports_modern_cache,
                    error: None,
                };
            }
        }

        HfCliStatus {
            available: false,
            executable: None,
            version: None,
            supports_modern_cache: false,
            error: Some(
                "Hugging Face CLI (`hf`) was not found on PATH. Install `huggingface_hub` CLI and click Relaunch App."
                    .to_string(),
            ),
        }
    }

    pub async fn scan_repo(
        &self,
        repo_input: String,
        repo_type_override: Option<String>,
        revision_override: Option<String>,
    ) -> Result<HfRepoScanResult, String> {
        let parsed = parse_repo_input(&repo_input, repo_type_override, revision_override)?;
        let token = self.active_token()?;
        let api_segment = repo_type_api_segment(&parsed.repo_type);

        let info_url = format!("https://huggingface.co/api/{api_segment}/{}", parsed.repo_id);
        let info_bytes = self.get_with_retry(&info_url, token.as_deref()).await?;
        let info: HfRepoInfoResponse = serde_json::from_slice(&info_bytes)
            .map_err(|e| format!("Failed parsing Hugging Face repository metadata: {e}"))?;

        let resolved_id = info.id.unwrap_or_else(|| parsed.repo_id.clone());
        let revision = parsed
            .revision
            .or(info.sha)
            .unwrap_or_else(|| "main".to_string());
        let is_gated = match &info.gated {
            serde_json::Value::Bool(b) => *b,
            serde_json::Value::String(s) => !s.eq_ignore_ascii_case("false") && !s.is_empty(),
            _ => false,
        };

        let encoded_rev = percent_encode_segment(&revision);
        let tree_url = format!(
            "https://huggingface.co/api/{api_segment}/{resolved_id}/tree/{encoded_rev}?recursive=true"
        );
        let tree_bytes = self.get_with_retry(&tree_url, token.as_deref()).await?;
        let entries: Vec<HfTreeEntry> = serde_json::from_slice(&tree_bytes)
            .map_err(|e| format!("Failed parsing Hugging Face repository file list: {e}"))?;

        let mut files: Vec<HfRepoFile> = entries
            .into_iter()
            .filter(|entry| entry.entry_type == "file")
            .map(|entry| {
                let lfs_size = entry.lfs.as_ref().and_then(|l| l.size);
                let lfs_oid = entry.lfs.as_ref().and_then(|l| l.oid.clone());
                HfRepoFile {
                    path: entry.path,
                    size: lfs_size.or(entry.size).unwrap_or(0),
                    oid: lfs_oid.or(entry.oid),
                }
            })
            .collect();

        files.sort_by(|a, b| a.path.cmp(&b.path));
        let total_files = files.len();
        let total_size_bytes = files.iter().map(|f| f.size).sum();

        Ok(HfRepoScanResult {
            repo_id: resolved_id,
            repo_type: parsed.repo_type,
            revision,
            is_private: info.private,
            is_gated,
            total_files,
            total_size_bytes,
            files,
        })
    }

    pub async fn calculate_storage(
        &self,
        local_dir: String,
        files: Vec<HfRepoFile>,
    ) -> Result<HfStorageEstimate, String> {
        let trimmed = local_dir.trim().to_string();
        if trimmed.is_empty() {
            return Err("Select a local directory first.".to_string());
        }

        let target_path = PathBuf::from(&trimmed);
        let existing_probe = find_existing_ancestor(&target_path).ok_or_else(|| {
            format!("Unable to inspect disk volume for selected path: {trimmed}")
        })?;
        let (available_disk_bytes, total_disk_bytes) = query_disk_space(&existing_probe)?;

        let settings = self.db.get_settings()?;
        let max_chunk_bytes = settings.chunk_size_mib.saturating_mul(1024 * 1024);

        let total_files = files.len();
        let total_required_bytes: u64 = files.iter().map(|f| f.size).sum();
        let largest_file_bytes = files.iter().map(|f| f.size).max().unwrap_or(0);

        let zstd_headroom = largest_file_bytes.min(max_chunk_bytes);
        let estimated_save_storage_peak_bytes = largest_file_bytes.saturating_add(zstd_headroom);
        let estimated_normal_peak_bytes = total_required_bytes.saturating_add(zstd_headroom);

        Ok(HfStorageEstimate {
            local_dir: trimmed,
            available_disk_bytes,
            total_disk_bytes,
            total_files,
            total_required_bytes,
            largest_file_bytes,
            estimated_save_storage_peak_bytes,
            estimated_normal_peak_bytes,
            save_storage_fits: available_disk_bytes >= estimated_save_storage_peak_bytes,
            normal_fits: available_disk_bytes >= estimated_normal_peak_bytes,
            disk_space_saved_bytes: total_required_bytes.saturating_sub(largest_file_bytes),
        })
    }

    pub fn list_jobs(&self) -> Result<Vec<HfJobRecord>, String> {
        self.db.list_hf_jobs()
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn start_job(
        self: &Arc<Self>,
        app: AppHandle,
        repo_id: String,
        repo_type: String,
        revision: String,
        download_scope: String,
        storage_mode: String,
        local_dir: String,
        files: Vec<HfRepoFile>,
        target_peer_id: Option<i64>,
        target_peer_title: Option<String>,
    ) -> Result<HfJobRecord, String> {
        if files.is_empty() {
            return Err("No files selected for download.".to_string());
        }
        let normalized_mode = match storage_mode.as_str() {
            "save_storage" | "normal" => storage_mode,
            other => return Err(format!("Unsupported storage mode: {other}")),
        };
        let normalized_scope = match download_scope.as_str() {
            "repo" | "files" => download_scope,
            _ => "files".to_string(),
        };

        let cli = self.check_cli(&app).await;
        if !cli.available {
            return Err(cli.error.unwrap_or_else(|| {
                "Hugging Face CLI (`hf`) is required to download repositories.".to_string()
            }));
        }

        tokio::fs::create_dir_all(&local_dir)
            .await
            .map_err(|e| format!("Failed creating target download folder: {e}"))?;

        let settings = self.db.get_settings()?;
        let peer_id = target_peer_id.unwrap_or(settings.target_peer_id);
        let peer_title = target_peer_title
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| {
                if peer_id == 0 {
                    "Saved Messages".to_string()
                } else {
                    settings.target_peer_title.clone()
                }
            });

        let job_id = Uuid::new_v4().to_string();
        let short_id = &job_id[..8];
        let slug = sanitize_slug(&repo_id);
        let job_dir = PathBuf::from(&local_dir).join(format!("hf-{slug}-{short_id}"));
        let now = Utc::now().to_rfc3339();
        let total_bytes: u64 = files.iter().map(|f| f.size).sum();

        let items: Vec<HfQueueItemRecord> = files
            .iter()
            .enumerate()
            .map(|(index, file)| HfQueueItemRecord {
                id: format!("{job_id}-item-{index}"),
                job_id: job_id.clone(),
                item_index: index,
                relative_path: file.path.clone(),
                size_bytes: file.size,
                status: "pending".to_string(),
                attempts: 0,
                transfer_id: None,
                error: None,
                updated_at: now.clone(),
            })
            .collect();

        let job = HfJobRecord {
            id: job_id.clone(),
            repo_id,
            repo_type,
            revision,
            download_scope: normalized_scope,
            storage_mode: normalized_mode,
            local_dir,
            job_dir: job_dir.to_string_lossy().to_string(),
            peer_id,
            peer_title,
            total_files: items.len(),
            completed_files: 0,
            failed_files: 0,
            total_bytes,
            downloaded_bytes: 0,
            completed_bytes: 0,
            progress: 0.0,
            speed_bps: 0.0,
            current_file: None,
            current_stage: "Queued Hugging Face pipeline...".to_string(),
            retry_count: 0,
            status: "queued".to_string(),
            error: None,
            created_at: now.clone(),
            updated_at: now,
            items,
        };

        self.db.upsert_hf_job(&job)?;
        self.ws.emit(&WsEvent::HfJobUpdated { job: job.clone() });
        self.spawn_job_runner(app, job.clone(), cli).await;
        Ok(job)
    }

    pub async fn retry_job(
        self: &Arc<Self>,
        app: AppHandle,
        job_id: String,
    ) -> Result<HfJobRecord, String> {
        {
            let running = self.running_jobs.lock().await;
            if running.contains_key(&job_id) {
                return Err("This Hugging Face job is already running.".to_string());
            }
        }

        let mut job = self
            .db
            .get_hf_job(&job_id)?
            .ok_or_else(|| "Hugging Face job not found.".to_string())?;

        if job.status == "completed" {
            return Err("This job has already completed.".to_string());
        }
        if job.items.is_empty() {
            return Err("No remaining queue items found for this job.".to_string());
        }

        let cli = self.check_cli(&app).await;
        if !cli.available {
            return Err(cli.error.unwrap_or_else(|| {
                "Hugging Face CLI (`hf`) is not available on PATH.".to_string()
            }));
        }

        let now = Utc::now().to_rfc3339();
        for item in &mut job.items {
            if item.status != "completed" {
                item.status = "pending".to_string();
                item.error = None;
                item.updated_at = now.clone();
            }
        }
        job.status = "queued".to_string();
        job.failed_files = 0;
        job.speed_bps = 0.0;
        job.error = None;
        job.current_stage = "Resuming Hugging Face queue...".to_string();
        job.updated_at = now;

        self.db.upsert_hf_job(&job)?;
        self.ws.emit(&WsEvent::HfJobUpdated { job: job.clone() });
        self.spawn_job_runner(app, job.clone(), cli).await;
        Ok(job)
    }

    pub async fn cancel_job(&self, job_id: &str) -> Result<(), String> {
        let handle = self.running_jobs.lock().await.get(job_id).cloned();
        if let Some(handle) = handle {
            handle.cancel.store(true, Ordering::Relaxed);
            if let Some(child) = handle.active_child.lock().await.take() {
                let _ = child.kill();
            }
            if let Ok(Some(job)) = self.db.get_hf_job(job_id) {
                for item in &job.items {
                    if item.status == "uploading"
                        && let Some(tid) = &item.transfer_id
                    {
                        let _ = self.telegram.cancel_transfer(tid).await;
                    }
                }
                self.ws.emit(&WsEvent::HfJobProgress {
                    job_id: job.id.clone(),
                    status: job.status.clone(),
                    current_file: job.current_file.clone(),
                    current_stage: "Cancelling job and stopping active transfers...".to_string(),
                    progress: job.progress,
                    downloaded_bytes: job.downloaded_bytes,
                    completed_bytes: job.completed_bytes,
                    total_bytes: job.total_bytes,
                    speed_bps: 0.0,
                    completed_files: job.completed_files,
                });
            }
            self.ws
                .emit_log("warn", format!("Cancelling Hugging Face job {job_id}..."));
            return Ok(());
        }

        if let Some(mut job) = self.db.get_hf_job(job_id)? {
            let is_active = matches!(
                job.status.as_str(),
                "queued" | "downloading" | "uploading" | "cleaning"
            );
            if !is_active {
                return Ok(());
            }

            let now = Utc::now().to_rfc3339();
            job.status = "cancelled".to_string();
            job.speed_bps = 0.0;
            job.current_stage = "cancelled".to_string();
            job.error = Some("Job cancelled by user.".to_string());
            job.updated_at = now.clone();
            for item in &mut job.items {
                if item.status != "completed" {
                    item.status = "cancelled".to_string();
                    item.error = Some("Job cancelled by user.".to_string());
                    item.updated_at = now.clone();
                }
            }

            let _ = tokio::fs::remove_dir_all(&job.job_dir).await;
            if let Ok(hf_home) = self.job_hf_home_dir(job_id) {
                let _ = tokio::fs::remove_dir_all(hf_home).await;
            }
            self.db.upsert_hf_job(&job)?;
            self.ws.emit(&WsEvent::HfJobUpdated { job });
            self.ws
                .emit_log("warn", format!("Cancelled inactive Hugging Face job {job_id}."));
            return Ok(());
        }

        Err("Hugging Face job not found.".to_string())
    }

    pub async fn delete_job(&self, job_id: &str) -> Result<(), String> {
        if self.running_jobs.lock().await.contains_key(job_id) {
            return Err("Cancel the running job before deleting it.".to_string());
        }
        if let Some(job) = self.db.get_hf_job(job_id)? {
            let _ = tokio::fs::remove_dir_all(&job.job_dir).await;
            let hf_home = self.job_hf_home_dir(job_id)?;
            let _ = tokio::fs::remove_dir_all(hf_home).await;
        }
        self.db.delete_hf_job(job_id)
    }

    pub async fn get_cache_summary(&self, app: &AppHandle) -> Result<HfCacheSummary, String> {
        let hf_root = self.hf_staging_root()?;
        let (staging_bytes, staging_file_count) = dir_size_stats(&hf_root).await;

        let mut system_cache_output = String::new();
        let cli = self.check_cli(app).await;
        if let Some(bin) = cli.executable {
            let sub_args = if cli.supports_modern_cache {
                ["cache", "ls"]
            } else {
                ["cache", "scan"]
            };
            if let Ok(output) = app.shell().command(&bin).args(sub_args).output().await {
                let combined = format!(
                    "{}{}",
                    String::from_utf8_lossy(&output.stdout),
                    String::from_utf8_lossy(&output.stderr)
                )
                .trim()
                .to_string();
                system_cache_output = combined;
            }
        }

        Ok(HfCacheSummary {
            staging_dir: hf_root.to_string_lossy().to_string(),
            staging_bytes,
            staging_file_count,
            system_cache_output,
        })
    }

    pub async fn clear_downloads_and_caches(
        &self,
        app: &AppHandle,
        prune_system_cache: bool,
    ) -> Result<HfCacheSummary, String> {
        if !self.running_jobs.lock().await.is_empty() {
            return Err(
                "Active Hugging Face jobs are running. Cancel or wait for them before clearing caches."
                    .to_string(),
            );
        }

        let jobs = self.db.list_hf_jobs()?;
        for job in jobs {
            if !job.job_dir.trim().is_empty() {
                let _ = tokio::fs::remove_dir_all(&job.job_dir).await;
            }
        }

        let hf_root = self.hf_staging_root()?;
        let _ = tokio::fs::remove_dir_all(&hf_root).await;
        let _ = tokio::fs::create_dir_all(&hf_root).await;

        if prune_system_cache {
            let cli = self.check_cli(app).await;
            if let Some(bin) = cli.executable
                && cli.supports_modern_cache
            {
                let _ = app
                    .shell()
                    .command(&bin)
                    .args(["cache", "prune"])
                    .output()
                    .await;
            }
        }

        self.db.clear_finished_hf_jobs()?;
        self.ws.emit_log(
            "info",
            "Cleared Hugging Face staging downloads, temporary queue entries, and local caches.",
        );
        self.get_cache_summary(app).await
    }

    async fn spawn_job_runner(
        self: &Arc<Self>,
        app: AppHandle,
        mut job: HfJobRecord,
        cli: HfCliStatus,
    ) {
        let handle = Arc::new(RunningJobHandle {
            cancel: Arc::new(AtomicBool::new(false)),
            active_child: Arc::new(Mutex::new(None)),
        });

        self.running_jobs
            .lock()
            .await
            .insert(job.id.clone(), Arc::clone(&handle));

        let mgr = Arc::clone(self);
        let hf_bin = cli.executable.unwrap_or_else(|| "hf".to_string());

        tokio::spawn(async move {
            let outcome = if job.storage_mode == "save_storage" {
                mgr.run_save_storage_job(&app, &hf_bin, &mut job, Arc::clone(&handle))
                    .await
            } else {
                mgr.run_normal_job(&app, &hf_bin, &mut job, Arc::clone(&handle))
                    .await
            };

            mgr.running_jobs.lock().await.remove(&job.id);

            match outcome {
                Ok(()) => {
                    job.status = "completed".to_string();
                    job.downloaded_bytes = job.total_bytes;
                    job.completed_bytes = job.total_bytes;
                    job.progress = 100.0;
                    job.speed_bps = 0.0;
                    job.current_file = None;
                    job.current_stage = format!(
                        "Uploaded {} file(s) to {} and cleared local downloads & HF caches.",
                        job.completed_files, job.peer_title
                    );
                    job.updated_at = Utc::now().to_rfc3339();
                    let _ = mgr.cleanup_job_artifacts(&app, &job, cli.supports_modern_cache).await;
                    let _ = mgr.db.upsert_hf_job(&job);
                    // Purge temporary DB queue rows once the entire job completes cleanly.
                    let _ = mgr.db.purge_hf_queue_items(&job.id);
                    job.items.clear();
                    mgr.ws.emit(&WsEvent::HfJobUpdated { job: job.clone() });
                    mgr.ws.emit_log(
                        "info",
                        format!(
                            "Hugging Face job finished for {} ({} file(s) uploaded, disk cleaned).",
                            job.repo_id, job.completed_files
                        ),
                    );
                }
                Err(err) => {
                    let was_cancelled = handle.cancel.load(Ordering::Relaxed);
                    job.status = if was_cancelled {
                        "cancelled".to_string()
                    } else {
                        "failed".to_string()
                    };
                    job.speed_bps = 0.0;
                    job.current_stage = job.status.clone();
                    job.error = Some(err.clone());
                    job.updated_at = Utc::now().to_rfc3339();
                    let _ = mgr.cleanup_job_artifacts(&app, &job, cli.supports_modern_cache).await;
                    let _ = mgr.db.upsert_hf_job(&job);
                    mgr.ws.emit(&WsEvent::HfJobUpdated { job: job.clone() });
                    mgr.ws.emit_log(
                        if was_cancelled { "warn" } else { "error" },
                        format!("Hugging Face job {} {}: {err}", job.repo_id, job.status),
                    );
                }
            }
        });
    }

    async fn run_save_storage_job(
        &self,
        app: &AppHandle,
        hf_bin: &str,
        job: &mut HfJobRecord,
        handle: Arc<RunningJobHandle>,
    ) -> Result<(), String> {
        let job_dir = PathBuf::from(&job.job_dir);
        let hf_home = self.job_hf_home_dir(&job.id)?;
        tokio::fs::create_dir_all(&job_dir)
            .await
            .map_err(|e| format!("Failed creating job directory: {e}"))?;
        tokio::fs::create_dir_all(&hf_home)
            .await
            .map_err(|e| format!("Failed creating HF cache directory: {e}"))?;

        let total = job.items.len();
        for idx in 0..total {
            if handle.cancel.load(Ordering::Relaxed) {
                return Err("Job cancelled by user.".to_string());
            }
            if job.items[idx].status == "completed" {
                continue;
            }

            let rel_path = job.items[idx].relative_path.clone();
            let file_size = job.items[idx].size_bytes;
            let base_downloaded_bytes: u64 = job
                .items
                .iter()
                .take(idx)
                .map(|item| item.size_bytes)
                .sum();

            job.status = "downloading".to_string();
            job.current_file = Some(rel_path.clone());
            job.current_stage = format!(
                "[{}/{}] Downloading {} from Hugging Face...",
                idx + 1,
                total,
                rel_path
            );
            job.items[idx].status = "downloading".to_string();
            job.items[idx].error = None;
            job.items[idx].updated_at = Utc::now().to_rfc3339();
            self.persist_and_emit(job);

            let download_res = self
                .download_with_retry(
                    app,
                    hf_bin,
                    job,
                    idx,
                    std::slice::from_ref(&rel_path),
                    base_downloaded_bytes,
                    file_size,
                    &job_dir,
                    &hf_home,
                    Arc::clone(&handle),
                )
                .await;

            if let Err(err) = download_res {
                job.failed_files += 1;
                job.items[idx].status = if handle.cancel.load(Ordering::Relaxed) {
                    "cancelled".to_string()
                } else {
                    "failed".to_string()
                };
                job.items[idx].error = Some(err.clone());
                job.items[idx].updated_at = Utc::now().to_rfc3339();
                self.persist_and_emit(job);
                return Err(err);
            }

            let local_file = resolve_downloaded_path(&job_dir, &rel_path)?;
            job.downloaded_bytes = (base_downloaded_bytes + file_size).min(job.total_bytes);
            job.progress = compute_percentage(job.downloaded_bytes, job.total_bytes);
            job.speed_bps = 0.0;

            job.status = "uploading".to_string();
            job.current_stage = format!(
                "[{}/{}] Compressing & uploading {} to {}...",
                idx + 1,
                total,
                rel_path,
                job.peer_title
            );
            job.items[idx].status = "uploading".to_string();
            job.items[idx].updated_at = Utc::now().to_rfc3339();
            self.persist_and_emit(job);

            let upload_res = self
                .upload_file_with_retry(
                    job,
                    idx,
                    &local_file,
                    &rel_path,
                    Arc::clone(&handle.cancel),
                )
                .await;

            if let Err(err) = upload_res {
                job.failed_files += 1;
                job.items[idx].status = if handle.cancel.load(Ordering::Relaxed) {
                    "cancelled".to_string()
                } else {
                    "failed".to_string()
                };
                job.items[idx].error = Some(err.clone());
                job.items[idx].updated_at = Utc::now().to_rfc3339();
                self.persist_and_emit(job);
                return Err(err);
            }

            job.speed_bps = 0.0;
            job.items[idx].status = "deleting".to_string();
            job.current_stage = format!(
                "[{}/{}] Deleting {} from disk to free storage...",
                idx + 1,
                total,
                rel_path
            );
            self.persist_and_emit(job);

            remove_file_and_empty_parents(&local_file, &job_dir).await;
            let _ = tokio::fs::remove_dir_all(job_dir.join(".cache")).await;

            job.items[idx].status = "completed".to_string();
            job.items[idx].updated_at = Utc::now().to_rfc3339();
            job.completed_files = job.items.iter().filter(|i| i.status == "completed").count();
            job.completed_bytes = job.completed_bytes.saturating_add(file_size);
            job.downloaded_bytes = job.downloaded_bytes.max(job.completed_bytes);
            job.progress = compute_percentage(job.downloaded_bytes, job.total_bytes);
            self.persist_and_emit(job);
        }

        Ok(())
    }

    async fn run_normal_job(
        &self,
        app: &AppHandle,
        hf_bin: &str,
        job: &mut HfJobRecord,
        handle: Arc<RunningJobHandle>,
    ) -> Result<(), String> {
        let job_dir = PathBuf::from(&job.job_dir);
        let hf_home = self.job_hf_home_dir(&job.id)?;
        tokio::fs::create_dir_all(&job_dir)
            .await
            .map_err(|e| format!("Failed creating job directory: {e}"))?;
        tokio::fs::create_dir_all(&hf_home)
            .await
            .map_err(|e| format!("Failed creating HF cache directory: {e}"))?;

        job.status = "downloading".to_string();
        job.current_file = None;
        job.current_stage = format!(
            "Downloading {} file(s) from {} (Normal mode)...",
            job.total_files, job.repo_id
        );
        for item in &mut job.items {
            if item.status != "completed" {
                item.status = "downloading".to_string();
                item.updated_at = Utc::now().to_rfc3339();
            }
        }
        self.persist_and_emit(job);

        if job.download_scope == "repo" {
            self.download_repo_with_retry(
                app,
                hf_bin,
                job,
                &[],
                0,
                job.total_bytes,
                &job_dir,
                &hf_home,
                Arc::clone(&handle),
            )
            .await?;
        } else {
            let pending_items: Vec<(String, u64)> = job
                .items
                .iter()
                .filter(|item| item.status != "completed")
                .map(|item| (item.relative_path.clone(), item.size_bytes))
                .collect();
            let mut batch_base = job.completed_bytes;
            for chunk in pending_items.chunks(HF_NORMAL_BATCH_SIZE) {
                let batch_paths: Vec<String> = chunk.iter().map(|(p, _)| p.clone()).collect();
                let batch_bytes: u64 = chunk.iter().map(|(_, s)| *s).sum();
                self.download_repo_with_retry(
                    app,
                    hf_bin,
                    job,
                    &batch_paths,
                    batch_base,
                    batch_bytes,
                    &job_dir,
                    &hf_home,
                    Arc::clone(&handle),
                )
                .await?;
                batch_base = batch_base.saturating_add(batch_bytes);
            }
        }

        job.downloaded_bytes = job.total_bytes;
        job.progress = 100.0;
        job.speed_bps = 0.0;

        let total = job.items.len();
        for idx in 0..total {
            if handle.cancel.load(Ordering::Relaxed) {
                return Err("Job cancelled by user.".to_string());
            }
            if job.items[idx].status == "completed" {
                continue;
            }

            let rel_path = job.items[idx].relative_path.clone();
            let file_size = job.items[idx].size_bytes;
            let local_file = resolve_downloaded_path(&job_dir, &rel_path)?;

            job.status = "uploading".to_string();
            job.current_file = Some(rel_path.clone());
            job.current_stage = format!(
                "[{}/{}] Uploading {} to {}...",
                idx + 1,
                total,
                rel_path,
                job.peer_title
            );
            job.items[idx].status = "uploading".to_string();
            job.items[idx].updated_at = Utc::now().to_rfc3339();
            self.persist_and_emit(job);

            if let Err(err) = self
                .upload_file_with_retry(
                    job,
                    idx,
                    &local_file,
                    &rel_path,
                    Arc::clone(&handle.cancel),
                )
                .await
            {
                job.failed_files += 1;
                job.items[idx].status = if handle.cancel.load(Ordering::Relaxed) {
                    "cancelled".to_string()
                } else {
                    "failed".to_string()
                };
                job.items[idx].error = Some(err.clone());
                job.items[idx].updated_at = Utc::now().to_rfc3339();
                self.persist_and_emit(job);
                return Err(err);
            }

            job.speed_bps = 0.0;
            job.items[idx].status = "completed".to_string();
            job.items[idx].updated_at = Utc::now().to_rfc3339();
            job.completed_files = job.items.iter().filter(|i| i.status == "completed").count();
            job.completed_bytes = job.completed_bytes.saturating_add(file_size);
            self.persist_and_emit(job);
        }

        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    async fn download_with_retry(
        &self,
        app: &AppHandle,
        hf_bin: &str,
        job: &mut HfJobRecord,
        item_idx: usize,
        filenames: &[String],
        base_downloaded_bytes: u64,
        target_bytes: u64,
        job_dir: &Path,
        hf_home: &Path,
        handle: Arc<RunningJobHandle>,
    ) -> Result<(), String> {
        let mut last_err = String::new();
        for attempt in 1..=MAX_DOWNLOAD_RETRIES + 1 {
            if handle.cancel.load(Ordering::Relaxed) {
                return Err("Job cancelled by user.".to_string());
            }

            job.items[item_idx].attempts = attempt;
            self.persist_and_emit(job);

            match self
                .run_hf_download_cmd(
                    app,
                    hf_bin,
                    job,
                    filenames,
                    base_downloaded_bytes,
                    target_bytes,
                    job_dir,
                    hf_home,
                    Arc::clone(&handle),
                )
                .await
            {
                Ok(()) => return Ok(()),
                Err(err) => {
                    last_err = err;
                    job.speed_bps = 0.0;
                    if handle.cancel.load(Ordering::Relaxed) || attempt > MAX_DOWNLOAD_RETRIES {
                        break;
                    }
                    job.retry_count += 1;
                    let backoff_secs = match attempt {
                        1 => 3,
                        2 => 8,
                        _ => 15,
                    };
                    job.current_stage = format!(
                        "Download failed ({last_err}). Auto-retrying in {backoff_secs}s (attempt {}/{})...",
                        attempt + 1,
                        MAX_DOWNLOAD_RETRIES + 1
                    );
                    self.persist_and_emit(job);
                    if !cancellable_sleep(Duration::from_secs(backoff_secs), &handle.cancel).await {
                        return Err("Job cancelled by user.".to_string());
                    }
                }
            }
        }
        Err(last_err)
    }

    #[allow(clippy::too_many_arguments)]
    async fn download_repo_with_retry(
        &self,
        app: &AppHandle,
        hf_bin: &str,
        job: &mut HfJobRecord,
        filenames: &[String],
        base_downloaded_bytes: u64,
        target_bytes: u64,
        job_dir: &Path,
        hf_home: &Path,
        handle: Arc<RunningJobHandle>,
    ) -> Result<(), String> {
        let mut last_err = String::new();
        for attempt in 1..=MAX_DOWNLOAD_RETRIES + 1 {
            if handle.cancel.load(Ordering::Relaxed) {
                return Err("Job cancelled by user.".to_string());
            }

            match self
                .run_hf_download_cmd(
                    app,
                    hf_bin,
                    job,
                    filenames,
                    base_downloaded_bytes,
                    target_bytes,
                    job_dir,
                    hf_home,
                    Arc::clone(&handle),
                )
                .await
            {
                Ok(()) => return Ok(()),
                Err(err) => {
                    last_err = err;
                    job.speed_bps = 0.0;
                    if handle.cancel.load(Ordering::Relaxed) || attempt > MAX_DOWNLOAD_RETRIES {
                        break;
                    }
                    job.retry_count += 1;
                    let backoff_secs = match attempt {
                        1 => 4,
                        2 => 10,
                        _ => 20,
                    };
                    job.current_stage = format!(
                        "Repo download failed ({last_err}). Auto-retrying in {backoff_secs}s..."
                    );
                    self.persist_and_emit(job);
                    if !cancellable_sleep(Duration::from_secs(backoff_secs), &handle.cancel).await {
                        return Err("Job cancelled by user.".to_string());
                    }
                }
            }
        }
        Err(last_err)
    }

    #[allow(clippy::too_many_arguments)]
    async fn run_hf_download_cmd(
        &self,
        app: &AppHandle,
        hf_bin: &str,
        job: &mut HfJobRecord,
        filenames: &[String],
        base_downloaded_bytes: u64,
        target_bytes: u64,
        job_dir: &Path,
        hf_home: &Path,
        handle: Arc<RunningJobHandle>,
    ) -> Result<(), String> {
        let token = self.active_token()?;

        let mut args: Vec<String> = vec!["download".to_string(), job.repo_id.clone()];
        for name in filenames {
            args.push(name.clone());
        }
        args.push("--repo-type".to_string());
        args.push(job.repo_type.clone());
        args.push("--revision".to_string());
        args.push(job.revision.clone());
        args.push("--local-dir".to_string());
        args.push(job_dir.to_string_lossy().to_string());

        let mut cmd = app
            .shell()
            .command(hf_bin)
            .args(args)
            .env("HF_HOME", hf_home.to_string_lossy().to_string())
            .env("HF_HUB_DISABLE_TELEMETRY", "1")
            .env("PYTHONUNBUFFERED", "1")
            .set_process_group(true)
            .kill_on_drop(true);

        if let Some(tok) = token {
            cmd = cmd.env("HF_TOKEN", tok);
        }

        let (mut rx, child) = cmd
            .spawn()
            .map_err(|e| format!("Failed launching `{hf_bin}` CLI: {e}"))?;

        *handle.active_child.lock().await = Some(child);

        let mut stderr_tail = String::new();
        let mut exit_code: Option<i32> = None;

        let (baseline_disk_bytes, _) = dir_size_stats(job_dir).await;
        let mut prev_in_flight: u64 = 0;
        let mut prev_tick = Instant::now();
        let mut smoothed_speed_bps: f64 = 0.0;
        let mut parsed_tqdm_speed: Option<f64> = None;
        let mut parsed_tqdm_pct: Option<f64> = None;
        let mut tick = tokio::time::interval(Duration::from_millis(400));
        tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);

        loop {
            tokio::select! {
                _ = tick.tick() => {
                    if handle.cancel.load(Ordering::Relaxed) {
                        if let Some(c) = handle.active_child.lock().await.take() {
                            let _ = c.kill();
                        }
                        return Err("Job cancelled by user.".to_string());
                    }

                    let (job_disk_bytes, _) = dir_size_stats(job_dir).await;
                    let mut in_flight = job_disk_bytes.saturating_sub(baseline_disk_bytes);
                    if in_flight == 0 {
                        let (cache_bytes, _) = dir_size_stats(hf_home).await;
                        in_flight = cache_bytes;
                    }
                    in_flight = in_flight.min(target_bytes);

                    if in_flight == 0
                        && let Some(pct) = parsed_tqdm_pct
                    {
                        in_flight = ((pct / 100.0) * target_bytes as f64) as u64;
                    }

                    let dt = prev_tick.elapsed().as_secs_f64().max(0.05);
                    let delta = in_flight.saturating_sub(prev_in_flight);
                    let instant_speed = if delta > 0 {
                        delta as f64 / dt
                    } else if let Some(tqdm_spd) = parsed_tqdm_speed {
                        tqdm_spd
                    } else {
                        0.0
                    };
                    smoothed_speed_bps = if smoothed_speed_bps <= 0.0 {
                        instant_speed
                    } else if instant_speed > 0.0 {
                        0.45 * instant_speed + 0.55 * smoothed_speed_bps
                    } else {
                        smoothed_speed_bps * 0.6
                    };
                    if smoothed_speed_bps < 1.0 {
                        smoothed_speed_bps = 0.0;
                    }

                    prev_in_flight = in_flight;
                    prev_tick = Instant::now();

                    let downloaded = base_downloaded_bytes
                        .saturating_add(in_flight)
                        .min(job.total_bytes);
                    let downloaded = downloaded.max(job.downloaded_bytes);
                    let progress = if job.total_bytes > 0 {
                        compute_percentage(downloaded, job.total_bytes)
                    } else {
                        parsed_tqdm_pct.unwrap_or(job.progress)
                    };

                    job.downloaded_bytes = downloaded;
                    job.progress = progress;
                    job.speed_bps = smoothed_speed_bps;
                    self.emit_progress(job);
                }
                maybe_event = rx.recv() => {
                    let Some(event) = maybe_event else {
                        break;
                    };

                    if handle.cancel.load(Ordering::Relaxed) {
                        if let Some(c) = handle.active_child.lock().await.take() {
                            let _ = c.kill();
                        }
                        return Err("Job cancelled by user.".to_string());
                    }

                    match event {
                        CommandEvent::Stdout(line) => {
                            let text = String::from_utf8_lossy(&line).trim().to_string();
                            if !text.is_empty() {
                                let (pct, spd) = parse_tqdm_metrics(&text);
                                if pct.is_some() {
                                    parsed_tqdm_pct = pct;
                                }
                                if spd.is_some() {
                                    parsed_tqdm_speed = spd;
                                }
                                job.current_stage = format!("hf: {}", truncate_stage(&text, 96));
                                self.emit_progress(job);
                            }
                        }
                        CommandEvent::Stderr(line) => {
                            let text = String::from_utf8_lossy(&line).trim().to_string();
                            if !text.is_empty() {
                                stderr_tail = text.clone();
                                let (pct, spd) = parse_tqdm_metrics(&text);
                                if pct.is_some() {
                                    parsed_tqdm_pct = pct;
                                }
                                if spd.is_some() {
                                    parsed_tqdm_speed = spd;
                                }
                                job.current_stage = format!("hf: {}", truncate_stage(&text, 96));
                                self.emit_progress(job);
                            }
                        }
                        CommandEvent::Error(err) => {
                            stderr_tail = err;
                        }
                        CommandEvent::Terminated(payload) => {
                            exit_code = payload.code;
                            break;
                        }
                        _ => {}
                    }
                }
            }
        }

        *handle.active_child.lock().await = None;

        if handle.cancel.load(Ordering::Relaxed) {
            return Err("Job cancelled by user.".to_string());
        }

        if exit_code == Some(0) {
            let downloaded = base_downloaded_bytes
                .saturating_add(target_bytes)
                .min(job.total_bytes)
                .max(job.downloaded_bytes);
            job.downloaded_bytes = downloaded;
            job.progress = compute_percentage(downloaded, job.total_bytes);
            job.speed_bps = 0.0;
            self.emit_progress(job);
            Ok(())
        } else {
            job.speed_bps = 0.0;
            let reason = if stderr_tail.is_empty() {
                format!("hf CLI exited with status {:?}", exit_code)
            } else {
                truncate_stage(&stderr_tail, 180)
            };
            Err(reason)
        }
    }

    async fn upload_file_with_retry(
        &self,
        job: &mut HfJobRecord,
        item_idx: usize,
        local_file: &Path,
        rel_path: &str,
        cancel: Arc<AtomicBool>,
    ) -> Result<(), String> {
        let mut last_err = String::new();
        let display_name = format!("{}___{}", sanitize_slug(&job.repo_id), rel_path.replace(['/', '\\'], "__"));

        for attempt in 1..=MAX_UPLOAD_RETRIES + 1 {
            if cancel.load(Ordering::Relaxed) {
                return Err("Job cancelled by user.".to_string());
            }

            let hook: UploadProgressHook = {
                let ws = self.ws.clone();
                let job_id = job.id.clone();
                let current_file = job.current_file.clone();
                let downloaded_bytes = job.downloaded_bytes;
                let completed_bytes = job.completed_bytes;
                let total_bytes = job.total_bytes;
                let progress = job.progress;
                let completed_files = job.completed_files;
                let rel = rel_path.to_string();
                Arc::new(move |_upload_pct, speed_bps, stage| {
                    ws.emit(&WsEvent::HfJobProgress {
                        job_id: job_id.clone(),
                        status: "uploading".to_string(),
                        current_file: current_file.clone(),
                        current_stage: format!("{rel}: {stage}"),
                        progress,
                        downloaded_bytes,
                        completed_bytes,
                        total_bytes,
                        speed_bps,
                        completed_files,
                    });
                })
            };

            match self
                .telegram
                .upload_file_and_wait(
                    local_file.to_string_lossy().to_string(),
                    Some(job.peer_id),
                    Some(job.peer_title.clone()),
                    Some(display_name.clone()),
                    Arc::clone(&cancel),
                    Some(hook),
                )
                .await
            {
                Ok(record) => {
                    job.items[item_idx].transfer_id = Some(record.id);
                    return Ok(());
                }
                Err(err) => {
                    last_err = err;
                    job.speed_bps = 0.0;
                    if cancel.load(Ordering::Relaxed) || attempt > MAX_UPLOAD_RETRIES {
                        break;
                    }
                    job.retry_count += 1;
                    let backoff_secs = match attempt {
                        1 => 5,
                        2 => 12,
                        _ => 25,
                    };
                    job.current_stage = format!(
                        "Telegram upload failed for {rel_path} ({last_err}). Retrying in {backoff_secs}s..."
                    );
                    self.persist_and_emit(job);
                    if !cancellable_sleep(Duration::from_secs(backoff_secs), &cancel).await {
                        return Err("Job cancelled by user.".to_string());
                    }
                }
            }
        }
        Err(last_err)
    }

    async fn cleanup_job_artifacts(
        &self,
        app: &AppHandle,
        job: &HfJobRecord,
        supports_modern_cache: bool,
    ) -> Result<(), String> {
        if job.status == "completed" || job.status == "cancelled" {
            let _ = tokio::fs::remove_dir_all(&job.job_dir).await;
            let hf_home = self.job_hf_home_dir(&job.id)?;
            let _ = tokio::fs::remove_dir_all(hf_home).await;
            if supports_modern_cache {
                let _ = app
                    .shell()
                    .command("hf")
                    .args(["cache", "prune"])
                    .output()
                    .await;
            }
        } else {
            // Even on partial failure, clean isolated HF metadata cache while preserving
            // already-downloaded local files if user wants to retry without re-downloading.
            let hf_home = self.job_hf_home_dir(&job.id)?;
            let _ = tokio::fs::remove_dir_all(hf_home).await;
        }
        Ok(())
    }

    fn persist_and_emit(&self, job: &mut HfJobRecord) {
        job.updated_at = Utc::now().to_rfc3339();
        let _ = self.db.upsert_hf_job(job);
        self.ws.emit(&WsEvent::HfJobUpdated { job: job.clone() });
    }

    fn emit_progress(&self, job: &HfJobRecord) {
        self.ws.emit(&WsEvent::HfJobProgress {
            job_id: job.id.clone(),
            status: job.status.clone(),
            current_file: job.current_file.clone(),
            current_stage: job.current_stage.clone(),
            progress: job.progress,
            downloaded_bytes: job.downloaded_bytes,
            completed_bytes: job.completed_bytes,
            total_bytes: job.total_bytes,
            speed_bps: job.speed_bps,
            completed_files: job.completed_files,
        });
    }

    fn active_token(&self) -> Result<Option<String>, String> {
        Ok(self
            .db
            .get_hf_credentials()?
            .map(|c| c.token.trim().to_string())
            .filter(|t| !t.is_empty()))
    }

    fn hf_staging_root(&self) -> Result<PathBuf, String> {
        let settings = self.db.get_settings()?;
        let base = if settings.staging_dir.trim().is_empty() {
            std::env::temp_dir().join("telegram-mega")
        } else {
            PathBuf::from(&settings.staging_dir)
        };
        Ok(base.join("hf-plugin"))
    }

    fn job_hf_home_dir(&self, job_id: &str) -> Result<PathBuf, String> {
        Ok(self.hf_staging_root()?.join("hf-cache").join(job_id))
    }

    async fn get_with_retry(&self, url: &str, token: Option<&str>) -> Result<Vec<u8>, String> {
        let mut last_err = String::new();
        for attempt in 1..=MAX_HTTP_ATTEMPTS {
            let mut req = self.http.get(url);
            if let Some(tok) = token.map(str::trim).filter(|s| !s.is_empty()) {
                req = req.bearer_auth(tok);
            }

            match req.send().await {
                Ok(resp) => {
                    let status = resp.status();
                    if status.is_success() {
                        return resp
                            .bytes()
                            .await
                            .map(|b| b.to_vec())
                            .map_err(|e| format!("Failed reading Hugging Face response: {e}"));
                    }

                    let body = resp.text().await.unwrap_or_default();
                    if status.as_u16() == 401 || status.as_u16() == 403 {
                        return Err(
                            "Hugging Face rejected the request (401/403). Check your HF token or gated repo access."
                                .to_string(),
                        );
                    }
                    if status.as_u16() == 404 {
                        return Err(
                            "Hugging Face repository or revision was not found (404). Check the URL and repo type."
                                .to_string(),
                        );
                    }
                    last_err = format!(
                        "Hugging Face returned HTTP {}: {}",
                        status.as_u16(),
                        truncate_stage(&body, 140)
                    );
                }
                Err(err) => {
                    last_err = format!("Hugging Face network error: {err}");
                }
            }

            if attempt < MAX_HTTP_ATTEMPTS {
                let delay = Duration::from_secs(1u64 << (attempt - 1));
                tokio::time::sleep(delay).await;
            }
        }
        Err(last_err)
    }
}

fn parse_repo_input(
    raw_input: &str,
    repo_type_override: Option<String>,
    revision_override: Option<String>,
) -> Result<ParsedRepoSpec, String> {
    let trimmed = raw_input.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err("Enter a Hugging Face repository URL or ID.".to_string());
    }

    let mut inferred_type = "model".to_string();
    let mut inferred_revision: Option<String> = None;

    let clean_path = if let Some(rest) = trimmed.strip_prefix("hf://") {
        rest.to_string()
    } else if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        let without_scheme = trimmed
            .split_once("://")
            .map(|(_, rhs)| rhs)
            .unwrap_or(trimmed);
        let (_, path_part) = without_scheme
            .split_once('/')
            .ok_or_else(|| "Invalid Hugging Face URL.".to_string())?;
        path_part
            .split(['?', '#'])
            .next()
            .unwrap_or("")
            .trim_matches('/')
            .to_string()
    } else {
        trimmed.trim_matches('/').to_string()
    };

    let mut segments: Vec<&str> = clean_path.split('/').filter(|s| !s.is_empty()).collect();
    if let Some(&first) = segments.first() {
        if first.eq_ignore_ascii_case("datasets") {
            inferred_type = "dataset".to_string();
            segments.remove(0);
        } else if first.eq_ignore_ascii_case("spaces") {
            inferred_type = "space".to_string();
            segments.remove(0);
        } else if first.eq_ignore_ascii_case("models") {
            inferred_type = "model".to_string();
            segments.remove(0);
        }
    }

    if segments.is_empty() {
        return Err("Could not parse a repository ID from that Hugging Face link.".to_string());
    }

    // Handle URLs like owner/repo/tree/main or owner/repo/blob/v1/...
    let repo_id = if segments.len() >= 2 {
        if let Some(pos) = segments.iter().position(|&s| s == "tree" || s == "blob" || s == "resolve") {
            if let Some(rev) = segments.get(pos + 1) {
                inferred_revision = Some((*rev).to_string());
            }
            segments[..pos.min(2)].join("/")
        } else {
            format!("{}/{}", segments[0], segments[1])
        }
    } else {
        segments[0].to_string()
    };

    let final_type = repo_type_override
        .map(|s| s.trim().to_lowercase())
        .filter(|s| matches!(s.as_str(), "model" | "dataset" | "space"))
        .unwrap_or(inferred_type);

    let final_revision = revision_override
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .or(inferred_revision);

    Ok(ParsedRepoSpec {
        repo_id,
        repo_type: final_type,
        revision: final_revision,
    })
}

fn repo_type_api_segment(repo_type: &str) -> &'static str {
    match repo_type {
        "dataset" => "datasets",
        "space" => "spaces",
        _ => "models",
    }
}

fn percent_encode_segment(input: &str) -> String {
    input
        .bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                (b as char).to_string()
            }
            _ => format!("%{b:02X}"),
        })
        .collect()
}

fn sanitize_slug(input: &str) -> String {
    input
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '-'
            }
        })
        .collect()
}

fn truncate_stage(text: &str, max_chars: usize) -> String {
    let mut out = String::new();
    for (idx, ch) in text.chars().enumerate() {
        if idx >= max_chars {
            out.push('…');
            break;
        }
        out.push(ch);
    }
    out
}

fn resolve_downloaded_path(job_dir: &Path, relative_path: &str) -> Result<PathBuf, String> {
    let mut candidate = job_dir.to_path_buf();
    for part in relative_path.split(['/', '\\']).filter(|s| !s.is_empty()) {
        if part == ".." || part == "." {
            return Err(format!("Unsafe relative path from repository: {relative_path}"));
        }
        candidate.push(part);
    }
    if candidate.is_file() {
        Ok(candidate)
    } else {
        Err(format!(
            "Downloaded file missing on disk at {}",
            candidate.display()
        ))
    }
}

async fn remove_file_and_empty_parents(file_path: &Path, stop_at: &Path) {
    let _ = tokio::fs::remove_file(file_path).await;
    let mut current = file_path.parent().map(Path::to_path_buf);
    while let Some(dir) = current {
        if dir == stop_at || !dir.starts_with(stop_at) {
            break;
        }
        if tokio::fs::remove_dir(&dir).await.is_err() {
            break;
        }
        current = dir.parent().map(Path::to_path_buf);
    }
}

async fn cancellable_sleep(duration: Duration, cancel: &AtomicBool) -> bool {
    let step = Duration::from_millis(200);
    let mut elapsed = Duration::ZERO;
    while elapsed < duration {
        if cancel.load(Ordering::Relaxed) {
            return false;
        }
        let next = (duration - elapsed).min(step);
        tokio::time::sleep(next).await;
        elapsed += next;
    }
    !cancel.load(Ordering::Relaxed)
}

async fn dir_size_stats(root: &Path) -> (u64, usize) {
    if !root.exists() {
        return (0, 0);
    }
    let root_owned = root.to_path_buf();
    tokio::task::spawn_blocking(move || walk_dir_stats(&root_owned))
        .await
        .unwrap_or((0, 0))
}

fn walk_dir_stats(dir: &Path) -> (u64, usize) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return (0, 0);
    };
    let mut total_bytes: u64 = 0;
    let mut file_count: usize = 0;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            let (b, c) = walk_dir_stats(&path);
            total_bytes = total_bytes.saturating_add(b);
            file_count = file_count.saturating_add(c);
        } else if let Ok(meta) = entry.metadata() {
            total_bytes = total_bytes.saturating_add(meta.len());
            file_count = file_count.saturating_add(1);
        }
    }
    (total_bytes, file_count)
}

fn find_existing_ancestor(path: &Path) -> Option<PathBuf> {
    let mut cursor = Some(path);
    while let Some(p) = cursor {
        if p.exists() {
            return Some(p.to_path_buf());
        }
        cursor = p.parent();
    }
    None
}

#[cfg(windows)]
fn query_disk_space(path: &Path) -> Result<(u64, u64), String> {
    use std::os::windows::ffi::OsStrExt;

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetDiskFreeSpaceExW(
            lpDirectoryName: *const u16,
            lpFreeBytesAvailableToCaller: *mut u64,
            lpTotalNumberOfBytes: *mut u64,
            lpTotalNumberOfFreeBytes: *mut u64,
        ) -> i32;
    }

    let wide: Vec<u16> = path
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let mut free_available: u64 = 0;
    let mut total_bytes: u64 = 0;
    let mut total_free: u64 = 0;

    let ok = unsafe {
        GetDiskFreeSpaceExW(
            wide.as_ptr(),
            &mut free_available,
            &mut total_bytes,
            &mut total_free,
        )
    };
    if ok == 0 {
        Err(format!(
            "GetDiskFreeSpaceExW failed for {}",
            path.display()
        ))
    } else {
        Ok((free_available, total_bytes))
    }
}

#[cfg(not(windows))]
fn query_disk_space(path: &Path) -> Result<(u64, u64), String> {
    let output = std::process::Command::new("df")
        .args(["-k", &path.to_string_lossy()])
        .output()
        .map_err(|e| format!("Failed querying disk space: {e}"))?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    let data_line = stdout
        .lines()
        .nth(1)
        .ok_or_else(|| "Unexpected df output".to_string())?;
    let cols: Vec<&str> = data_line.split_whitespace().collect();
    if cols.len() < 4 {
        return Err("Unable to parse df columns".to_string());
    }
    let total_kb: u64 = cols[1].parse().unwrap_or(0);
    let avail_kb: u64 = cols[3].parse().unwrap_or(0);
    Ok((avail_kb.saturating_mul(1024), total_kb.saturating_mul(1024)))
}

fn compute_percentage(done: u64, total: u64) -> f64 {
    if total == 0 {
        return 0.0;
    }
    ((done as f64 / total as f64) * 100.0).clamp(0.0, 100.0)
}

fn parse_tqdm_metrics(line: &str) -> (Option<f64>, Option<f64>) {
    let mut pct: Option<f64> = None;
    for token in line.split(|c: char| c.is_whitespace() || c == '|') {
        if let Some(raw_num) = token.strip_suffix('%')
            && let Ok(val) = raw_num.trim().parse::<f64>()
            && (0.0..=100.0).contains(&val)
        {
            pct = Some(val);
        }
    }

    let mut speed_bps: Option<f64> = None;
    for raw in line.split([',', '[', ']']) {
        let trimmed = raw.trim();
        let lower = trimmed.to_ascii_lowercase();
        if !lower.ends_with("/s") || lower.contains("it/s") {
            continue;
        }
        let body = &trimmed[..trimmed.len() - 2].trim();
        let split_at = body
            .find(|c: char| !c.is_ascii_digit() && c != '.')
            .unwrap_or(body.len());
        if split_at == 0 {
            continue;
        }
        let Ok(num) = body[..split_at].parse::<f64>() else {
            continue;
        };
        let unit = body[split_at..].trim().to_ascii_lowercase();
        let mult = match unit.as_str() {
            "b" => 1.0,
            "k" | "kb" => 1_000.0,
            "kib" => 1_024.0,
            "m" | "mb" => 1_000_000.0,
            "mib" => 1_048_576.0,
            "g" | "gb" => 1_000_000_000.0,
            "gib" => 1_073_741_824.0,
            _ => continue,
        };
        speed_bps = Some(num * mult);
    }

    (pct, speed_bps)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_various_hf_repo_links() {
        let m1 = parse_repo_input("https://huggingface.co/meta-llama/Llama-3.2-1B", None, None)
            .expect("model url");
        assert_eq!(m1.repo_type, "model");
        assert_eq!(m1.repo_id, "meta-llama/Llama-3.2-1B");

        let d1 = parse_repo_input(
            "https://huggingface.co/datasets/HuggingFaceH4/ultrachat_200k/tree/main",
            None,
            None,
        )
        .expect("dataset url");
        assert_eq!(d1.repo_type, "dataset");
        assert_eq!(d1.repo_id, "HuggingFaceH4/ultrachat_200k");
        assert_eq!(d1.revision.as_deref(), Some("main"));

        let s1 = parse_repo_input("hf://spaces/gradio/hello_world", None, None).expect("hf uri");
        assert_eq!(s1.repo_type, "space");
        assert_eq!(s1.repo_id, "gradio/hello_world");

        let raw = parse_repo_input("openai-community/gpt2", None, None).expect("plain slug");
        assert_eq!(raw.repo_type, "model");
        assert_eq!(raw.repo_id, "openai-community/gpt2");
    }

    #[test]
    fn queries_local_disk_free_space() {
        let tmp = std::env::temp_dir();
        let (free, total) = query_disk_space(&tmp).expect("query disk space");
        assert!(total >= free);
        assert!(total > 0);
    }

    #[test]
    fn parses_tqdm_speed_and_percentage() {
        let (pct, spd) = parse_tqdm_metrics(
            "model.safetensors:  42%|████▏     | 1.26G/3.00G [00:15<00:21, 82.1MB/s]",
        );
        assert_eq!(pct, Some(42.0));
        assert!((spd.unwrap() - 82_100_000.0).abs() < 1.0);

        let (pct2, spd2) = parse_tqdm_metrics("Fetching 4 files:  50%|█████| 2/4 [00:05<00:05, 1.25it/s]");
        assert_eq!(pct2, Some(50.0));
        assert!(spd2.is_none());
    }
}
