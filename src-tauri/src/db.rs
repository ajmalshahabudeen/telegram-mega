use std::collections::HashMap;
use std::fmt;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use chrono::Utc;
use grammers_session::types::{
    ChannelState, DcOption, PeerId, PeerInfo, UpdateState, UpdatesState,
};
use grammers_session::{BoxFuture, Session, SessionData};
use rusqlite::backup::Backup;
use rusqlite::{Connection, OpenFlags, OptionalExtension, params};

use crate::models::{
    AppSettings, CredentialsSummary, DEFAULT_CHUNK_SIZE_MIB, HfJobRecord, HfQueueItemRecord,
    HfTokenSummary, StoredCredentials, StoredHfCredentials, TransferChunkRecord, TransferRecord,
};

#[derive(Clone)]
pub struct AppDatabase {
    conn: Arc<Mutex<Connection>>,
}

impl AppDatabase {
    pub fn open(db_path: &Path, default_download_dir: &str, default_staging_dir: &str) -> Result<Self, String> {
        if let Some(parent) = db_path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create database directory: {e}"))?;
        }

        let conn = Connection::open(db_path)
            .map_err(|e| format!("Failed to open SQLite database: {e}"))?;

        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            PRAGMA foreign_keys = ON;

            CREATE TABLE IF NOT EXISTS credentials (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                api_id INTEGER NOT NULL,
                api_hash TEXT NOT NULL,
                phone TEXT NOT NULL,
                user_id INTEGER,
                username TEXT,
                first_name TEXT,
                authorized INTEGER NOT NULL DEFAULT 0,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS mtproto_kv (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS mtproto_dc_options (
                dc_id INTEGER PRIMARY KEY,
                payload TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS mtproto_peers (
                peer_id INTEGER PRIMARY KEY,
                is_self INTEGER NOT NULL DEFAULT 0,
                payload TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS transfers (
                id TEXT PRIMARY KEY,
                kind TEXT NOT NULL,
                file_name TEXT NOT NULL,
                source_path TEXT,
                dest_path TEXT,
                original_size INTEGER NOT NULL,
                compressed_size INTEGER NOT NULL DEFAULT 0,
                compression_level INTEGER NOT NULL DEFAULT 3,
                chunk_count INTEGER NOT NULL DEFAULT 1,
                completed_chunks INTEGER NOT NULL DEFAULT 0,
                status TEXT NOT NULL,
                progress REAL NOT NULL DEFAULT 0,
                bytes_transferred INTEGER NOT NULL DEFAULT 0,
                speed_bps REAL NOT NULL DEFAULT 0,
                stage_label TEXT NOT NULL DEFAULT '',
                sha256 TEXT,
                peer_id INTEGER NOT NULL DEFAULT 0,
                peer_title TEXT NOT NULL DEFAULT 'Saved Messages',
                error TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS transfer_chunks (
                id TEXT PRIMARY KEY,
                transfer_id TEXT NOT NULL,
                chunk_index INTEGER NOT NULL,
                chunk_name TEXT NOT NULL,
                chunk_size INTEGER NOT NULL,
                sha256 TEXT NOT NULL,
                telegram_message_id INTEGER,
                peer_id INTEGER NOT NULL DEFAULT 0,
                status TEXT NOT NULL,
                FOREIGN KEY (transfer_id) REFERENCES transfers(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS hf_credentials (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                token TEXT NOT NULL,
                skipped INTEGER NOT NULL DEFAULT 0,
                username TEXT,
                verified INTEGER NOT NULL DEFAULT 0,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS hf_jobs (
                id TEXT PRIMARY KEY,
                repo_id TEXT NOT NULL,
                repo_type TEXT NOT NULL,
                revision TEXT NOT NULL,
                download_scope TEXT NOT NULL,
                storage_mode TEXT NOT NULL,
                local_dir TEXT NOT NULL,
                job_dir TEXT NOT NULL,
                peer_id INTEGER NOT NULL DEFAULT 0,
                peer_title TEXT NOT NULL DEFAULT 'Saved Messages',
                total_files INTEGER NOT NULL,
                completed_files INTEGER NOT NULL DEFAULT 0,
                failed_files INTEGER NOT NULL DEFAULT 0,
                total_bytes INTEGER NOT NULL DEFAULT 0,
                completed_bytes INTEGER NOT NULL DEFAULT 0,
                current_file TEXT,
                current_stage TEXT NOT NULL DEFAULT '',
                retry_count INTEGER NOT NULL DEFAULT 0,
                status TEXT NOT NULL,
                error TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS hf_queue_items (
                id TEXT PRIMARY KEY,
                job_id TEXT NOT NULL,
                item_index INTEGER NOT NULL,
                relative_path TEXT NOT NULL,
                size_bytes INTEGER NOT NULL DEFAULT 0,
                status TEXT NOT NULL,
                attempts INTEGER NOT NULL DEFAULT 0,
                transfer_id TEXT,
                error TEXT,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (job_id) REFERENCES hf_jobs(id) ON DELETE CASCADE
            );
            ",
        )
        .map_err(|e| format!("Failed to initialize SQLite tables: {e}"))?;

        let db = Self {
            conn: Arc::new(Mutex::new(conn)),
        };

        db.ensure_hf_tables()?;
        db.ensure_default_settings(default_download_dir, default_staging_dir)?;
        Ok(db)
    }

    pub fn ensure_hf_tables(&self) -> Result<(), String> {
        let conn = self.lock()?;
        conn.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS hf_credentials (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                token TEXT NOT NULL,
                skipped INTEGER NOT NULL DEFAULT 0,
                username TEXT,
                verified INTEGER NOT NULL DEFAULT 0,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS hf_jobs (
                id TEXT PRIMARY KEY,
                repo_id TEXT NOT NULL,
                repo_type TEXT NOT NULL,
                revision TEXT NOT NULL,
                download_scope TEXT NOT NULL,
                storage_mode TEXT NOT NULL,
                local_dir TEXT NOT NULL,
                job_dir TEXT NOT NULL,
                peer_id INTEGER NOT NULL DEFAULT 0,
                peer_title TEXT NOT NULL DEFAULT 'Saved Messages',
                total_files INTEGER NOT NULL,
                completed_files INTEGER NOT NULL DEFAULT 0,
                failed_files INTEGER NOT NULL DEFAULT 0,
                total_bytes INTEGER NOT NULL DEFAULT 0,
                completed_bytes INTEGER NOT NULL DEFAULT 0,
                current_file TEXT,
                current_stage TEXT NOT NULL DEFAULT '',
                retry_count INTEGER NOT NULL DEFAULT 0,
                status TEXT NOT NULL,
                error TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS hf_queue_items (
                id TEXT PRIMARY KEY,
                job_id TEXT NOT NULL,
                item_index INTEGER NOT NULL,
                relative_path TEXT NOT NULL,
                size_bytes INTEGER NOT NULL DEFAULT 0,
                status TEXT NOT NULL,
                attempts INTEGER NOT NULL DEFAULT 0,
                transfer_id TEXT,
                error TEXT,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (job_id) REFERENCES hf_jobs(id) ON DELETE CASCADE
            );
            ",
        )
        .map_err(|e| format!("Failed to ensure Hugging Face SQLite tables: {e}"))?;
        Ok(())
    }

    fn lock(&self) -> Result<std::sync::MutexGuard<'_, Connection>, String> {
        self.conn
            .lock()
            .map_err(|_| "SQLite database lock poisoned".to_string())
    }

    fn ensure_default_settings(&self, download_dir: &str, staging_dir: &str) -> Result<(), String> {
        let defaults = [
            ("chunk_size_mib", DEFAULT_CHUNK_SIZE_MIB.to_string()),
            ("compression_level", "3".to_string()),
            ("download_dir", download_dir.to_string()),
            ("staging_dir", staging_dir.to_string()),
            ("minimize_to_tray", "true".to_string()),
            ("target_peer_id", "0".to_string()),
            ("target_peer_title", "Saved Messages".to_string()),
            ("plugins_enabled", "false".to_string()),
            ("disabled_plugin_ids", "[]".to_string()),
        ];

        let conn = self.lock()?;
        for (key, value) in defaults {
            conn.execute(
                "INSERT OR IGNORE INTO settings (key, value) VALUES (?1, ?2)",
                params![key, value],
            )
            .map_err(|e| format!("Failed to seed setting {key}: {e}"))?;
        }
        Ok(())
    }

    pub fn get_settings(&self) -> Result<AppSettings, String> {
        let conn = self.lock()?;
        let mut stmt = conn
            .prepare("SELECT key, value FROM settings")
            .map_err(|e| format!("Failed to prepare settings query: {e}"))?;
        let mut map = HashMap::<String, String>::new();
        let rows = stmt
            .query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })
            .map_err(|e| format!("Failed to read settings: {e}"))?;
        for row in rows {
            let (k, v) = row.map_err(|e| format!("Failed to decode setting: {e}"))?;
            map.insert(k, v);
        }

        let chunk_size_mib = map
            .get("chunk_size_mib")
            .and_then(|v| v.parse::<u64>().ok())
            .unwrap_or(DEFAULT_CHUNK_SIZE_MIB)
            .clamp(10, DEFAULT_CHUNK_SIZE_MIB);
        let compression_level = map
            .get("compression_level")
            .and_then(|v| v.parse::<i32>().ok())
            .unwrap_or(3)
            .clamp(1, 19);
        let minimize_to_tray = map
            .get("minimize_to_tray")
            .map(|v| v == "true")
            .unwrap_or(true);
        let target_peer_id = map
            .get("target_peer_id")
            .and_then(|v| v.parse::<i64>().ok())
            .unwrap_or(0);
        let plugins_enabled = map
            .get("plugins_enabled")
            .map(|v| v == "true")
            .unwrap_or(false);
        let disabled_plugin_ids = map
            .get("disabled_plugin_ids")
            .and_then(|v| serde_json::from_str::<Vec<String>>(v).ok())
            .map(sanitize_plugin_ids)
            .unwrap_or_default();

        Ok(AppSettings {
            chunk_size_mib,
            compression_level,
            download_dir: map.get("download_dir").cloned().unwrap_or_default(),
            staging_dir: map.get("staging_dir").cloned().unwrap_or_default(),
            minimize_to_tray,
            target_peer_id,
            target_peer_title: map
                .get("target_peer_title")
                .cloned()
                .unwrap_or_else(|| "Saved Messages".to_string()),
            plugins_enabled,
            disabled_plugin_ids,
        })
    }

    pub fn save_settings(&self, settings: &AppSettings) -> Result<AppSettings, String> {
        let clamped_chunk = settings.chunk_size_mib.clamp(10, DEFAULT_CHUNK_SIZE_MIB);
        let clamped_level = settings.compression_level.clamp(1, 19);
        let sanitized_disabled_plugins = sanitize_plugin_ids(settings.disabled_plugin_ids.clone());
        let disabled_plugins_json = serde_json::to_string(&sanitized_disabled_plugins)
            .map_err(|e| format!("Failed to serialize disabled_plugin_ids: {e}"))?;
        let pairs = [
            ("chunk_size_mib", clamped_chunk.to_string()),
            ("compression_level", clamped_level.to_string()),
            ("download_dir", settings.download_dir.clone()),
            ("staging_dir", settings.staging_dir.clone()),
            ("minimize_to_tray", settings.minimize_to_tray.to_string()),
            ("target_peer_id", settings.target_peer_id.to_string()),
            ("target_peer_title", settings.target_peer_title.clone()),
            ("plugins_enabled", settings.plugins_enabled.to_string()),
            ("disabled_plugin_ids", disabled_plugins_json),
        ];

        {
            let conn = self.lock()?;
            for (key, value) in pairs {
                conn.execute(
                    "INSERT OR REPLACE INTO settings (key, value) VALUES (?1, ?2)",
                    params![key, value],
                )
                .map_err(|e| format!("Failed to update setting {key}: {e}"))?;
            }
        }
        self.get_settings()
    }

    pub fn save_credentials(&self, api_id: i32, api_hash: &str, phone: &str) -> Result<(), String> {
        let conn = self.lock()?;
        let now = Utc::now().to_rfc3339();
        conn.execute(
            "INSERT INTO credentials (id, api_id, api_hash, phone, authorized, updated_at)
             VALUES (1, ?1, ?2, ?3, 0, ?4)
             ON CONFLICT(id) DO UPDATE SET
               api_id = excluded.api_id,
               api_hash = excluded.api_hash,
               phone = excluded.phone,
               updated_at = excluded.updated_at",
            params![api_id, api_hash, phone, now],
        )
        .map_err(|e| format!("Failed to save Telegram credentials: {e}"))?;
        Ok(())
    }

    pub fn set_authorized_user(
        &self,
        user_id: i64,
        first_name: &str,
        username: Option<&str>,
    ) -> Result<(), String> {
        let conn = self.lock()?;
        let now = Utc::now().to_rfc3339();
        conn.execute(
            "UPDATE credentials
             SET user_id = ?1, first_name = ?2, username = ?3, authorized = 1, updated_at = ?4
             WHERE id = 1",
            params![user_id, first_name, username, now],
        )
        .map_err(|e| format!("Failed to update authorized user: {e}"))?;
        Ok(())
    }

    pub fn clear_authorization(&self, clear_credentials: bool) -> Result<(), String> {
        let conn = self.lock()?;
        conn.execute_batch(
            "
            DELETE FROM mtproto_kv;
            DELETE FROM mtproto_dc_options;
            DELETE FROM mtproto_peers;
            ",
        )
        .map_err(|e| format!("Failed to clear MTProto session tables: {e}"))?;

        if clear_credentials {
            conn.execute("DELETE FROM credentials WHERE id = 1", [])
                .map_err(|e| format!("Failed to clear credentials: {e}"))?;
        } else {
            let now = Utc::now().to_rfc3339();
            conn.execute(
                "UPDATE credentials SET authorized = 0, user_id = NULL, username = NULL, first_name = NULL, updated_at = ?1 WHERE id = 1",
                params![now],
            )
            .map_err(|e| format!("Failed to mark credentials unauthorized: {e}"))?;
        }
        Ok(())
    }

    pub fn get_credentials(&self) -> Result<Option<StoredCredentials>, String> {
        let conn = self.lock()?;
        conn.query_row(
            "SELECT api_id, api_hash, phone, user_id, username, first_name, authorized, updated_at
             FROM credentials WHERE id = 1",
            [],
            |row| {
                Ok(StoredCredentials {
                    api_id: row.get(0)?,
                    api_hash: row.get(1)?,
                    phone: row.get(2)?,
                    user_id: row.get(3)?,
                    username: row.get(4)?,
                    first_name: row.get(5)?,
                    authorized: row.get::<_, i64>(6)? != 0,
                    updated_at: row.get(7)?,
                })
            },
        )
        .optional()
        .map_err(|e| format!("Failed to load Telegram credentials: {e}"))
    }

    pub fn get_credentials_summary(&self) -> Result<Option<CredentialsSummary>, String> {
        Ok(self.get_credentials()?.map(|c| CredentialsSummary {
            api_id: c.api_id,
            api_hash_masked: mask_hash(&c.api_hash),
            phone: c.phone,
            authorized: c.authorized,
            updated_at: c.updated_at,
        }))
    }

    pub fn upsert_transfer(&self, transfer: &TransferRecord) -> Result<(), String> {
        let mut conn = self.lock()?;
        let tx = conn
            .transaction()
            .map_err(|e| format!("Failed to start transfer transaction: {e}"))?;

        tx.execute(
            "INSERT INTO transfers (
                id, kind, file_name, source_path, dest_path, original_size, compressed_size,
                compression_level, chunk_count, completed_chunks, status, progress,
                bytes_transferred, speed_bps, stage_label, sha256, peer_id, peer_title,
                error, created_at, updated_at
            ) VALUES (
                ?1, ?2, ?3, ?4, ?5, ?6, ?7,
                ?8, ?9, ?10, ?11, ?12,
                ?13, ?14, ?15, ?16, ?17, ?18,
                ?19, ?20, ?21
            )
            ON CONFLICT(id) DO UPDATE SET
                dest_path = excluded.dest_path,
                compressed_size = excluded.compressed_size,
                chunk_count = excluded.chunk_count,
                completed_chunks = excluded.completed_chunks,
                status = excluded.status,
                progress = excluded.progress,
                bytes_transferred = excluded.bytes_transferred,
                speed_bps = excluded.speed_bps,
                stage_label = excluded.stage_label,
                sha256 = excluded.sha256,
                error = excluded.error,
                updated_at = excluded.updated_at",
            params![
                transfer.id,
                transfer.kind,
                transfer.file_name,
                transfer.source_path,
                transfer.dest_path,
                transfer.original_size as i64,
                transfer.compressed_size as i64,
                transfer.compression_level,
                transfer.chunk_count as i64,
                transfer.completed_chunks as i64,
                transfer.status,
                transfer.progress,
                transfer.bytes_transferred as i64,
                transfer.speed_bps,
                transfer.stage_label,
                transfer.sha256,
                transfer.peer_id,
                transfer.peer_title,
                transfer.error,
                transfer.created_at,
                transfer.updated_at,
            ],
        )
        .map_err(|e| format!("Failed to upsert transfer: {e}"))?;

        for chunk in &transfer.chunks {
            tx.execute(
                "INSERT INTO transfer_chunks (
                    id, transfer_id, chunk_index, chunk_name, chunk_size,
                    sha256, telegram_message_id, peer_id, status
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
                ON CONFLICT(id) DO UPDATE SET
                    chunk_size = excluded.chunk_size,
                    sha256 = excluded.sha256,
                    telegram_message_id = excluded.telegram_message_id,
                    status = excluded.status",
                params![
                    chunk.id,
                    chunk.transfer_id,
                    chunk.chunk_index as i64,
                    chunk.chunk_name,
                    chunk.chunk_size as i64,
                    chunk.sha256,
                    chunk.telegram_message_id,
                    chunk.peer_id,
                    chunk.status,
                ],
            )
            .map_err(|e| format!("Failed to upsert transfer chunk: {e}"))?;
        }

        tx.commit()
            .map_err(|e| format!("Failed to commit transfer transaction: {e}"))?;
        Ok(())
    }

    pub fn list_transfers(&self, kind_filter: Option<&str>) -> Result<Vec<TransferRecord>, String> {
        let conn = self.lock()?;
        let sql = if kind_filter.is_some() {
            "SELECT id, kind, file_name, source_path, dest_path, original_size, compressed_size,
                    compression_level, chunk_count, completed_chunks, status, progress,
                    bytes_transferred, speed_bps, stage_label, sha256, peer_id, peer_title,
                    error, created_at, updated_at
             FROM transfers WHERE kind = ?1 ORDER BY created_at DESC"
        } else {
            "SELECT id, kind, file_name, source_path, dest_path, original_size, compressed_size,
                    compression_level, chunk_count, completed_chunks, status, progress,
                    bytes_transferred, speed_bps, stage_label, sha256, peer_id, peer_title,
                    error, created_at, updated_at
             FROM transfers ORDER BY created_at DESC"
        };

        let mut stmt = conn
            .prepare(sql)
            .map_err(|e| format!("Failed to prepare transfer query: {e}"))?;

        let map_row = |row: &rusqlite::Row<'_>| -> rusqlite::Result<TransferRecord> {
            Ok(TransferRecord {
                id: row.get(0)?,
                kind: row.get(1)?,
                file_name: row.get(2)?,
                source_path: row.get(3)?,
                dest_path: row.get(4)?,
                original_size: row.get::<_, i64>(5)? as u64,
                compressed_size: row.get::<_, i64>(6)? as u64,
                compression_level: row.get(7)?,
                chunk_count: row.get::<_, i64>(8)? as usize,
                completed_chunks: row.get::<_, i64>(9)? as usize,
                status: row.get(10)?,
                progress: row.get(11)?,
                bytes_transferred: row.get::<_, i64>(12)? as u64,
                speed_bps: row.get(13)?,
                stage_label: row.get(14)?,
                sha256: row.get(15)?,
                peer_id: row.get(16)?,
                peer_title: row.get(17)?,
                error: row.get(18)?,
                created_at: row.get(19)?,
                updated_at: row.get(20)?,
                chunks: Vec::new(),
            })
        };

        let mut records = Vec::new();
        if let Some(kind) = kind_filter {
            let rows = stmt
                .query_map(params![kind], map_row)
                .map_err(|e| format!("Failed to query transfers: {e}"))?;
            for row in rows {
                records.push(row.map_err(|e| format!("Failed to decode transfer row: {e}"))?);
            }
        } else {
            let rows = stmt
                .query_map([], map_row)
                .map_err(|e| format!("Failed to query transfers: {e}"))?;
            for row in rows {
                records.push(row.map_err(|e| format!("Failed to decode transfer row: {e}"))?);
            }
        }

        let mut chunk_stmt = conn
            .prepare(
                "SELECT id, transfer_id, chunk_index, chunk_name, chunk_size,
                        sha256, telegram_message_id, peer_id, status
                 FROM transfer_chunks WHERE transfer_id = ?1 ORDER BY chunk_index ASC",
            )
            .map_err(|e| format!("Failed to prepare chunk query: {e}"))?;

        for record in &mut records {
            let chunk_rows = chunk_stmt
                .query_map(params![&record.id], |row| {
                    Ok(TransferChunkRecord {
                        id: row.get(0)?,
                        transfer_id: row.get(1)?,
                        chunk_index: row.get::<_, i64>(2)? as usize,
                        chunk_name: row.get(3)?,
                        chunk_size: row.get::<_, i64>(4)? as u64,
                        sha256: row.get(5)?,
                        telegram_message_id: row.get(6)?,
                        peer_id: row.get(7)?,
                        status: row.get(8)?,
                    })
                })
                .map_err(|e| format!("Failed to query chunks: {e}"))?;
            for chunk in chunk_rows {
                record
                    .chunks
                    .push(chunk.map_err(|e| format!("Failed to decode chunk row: {e}"))?);
            }
        }

        Ok(records)
    }

    pub fn get_transfer(&self, transfer_id: &str) -> Result<Option<TransferRecord>, String> {
        let all = self.list_transfers(None)?;
        Ok(all.into_iter().find(|t| t.id == transfer_id))
    }

    pub fn delete_transfer(&self, transfer_id: &str) -> Result<(), String> {
        let conn = self.lock()?;
        conn.execute("DELETE FROM transfers WHERE id = ?1", params![transfer_id])
            .map_err(|e| format!("Failed to delete transfer: {e}"))?;
        Ok(())
    }

    pub fn backup_to_path(&self, dest_path: &Path) -> Result<u64, String> {
        if let Some(parent) = dest_path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create backup directory: {e}"))?;
        }

        let temp_path = dest_path.with_extension("db.tmp");
        let _ = std::fs::remove_file(&temp_path);

        let backup_result = (|| -> Result<(), String> {
            let src_conn = self.lock()?;
            let mut dst_conn = Connection::open(&temp_path)
                .map_err(|e| format!("Failed to create backup database file: {e}"))?;
            dst_conn
                .execute_batch("PRAGMA journal_mode = DELETE;")
                .map_err(|e| format!("Failed to configure backup journal mode: {e}"))?;
            let backup = Backup::new(&src_conn, &mut dst_conn)
                .map_err(|e| format!("Failed to initialize SQLite backup: {e}"))?;
            backup
                .run_to_completion(256, Duration::from_millis(5), None)
                .map_err(|e| format!("SQLite backup failed: {e}"))?;
            Ok(())
        })();

        if let Err(err) = backup_result {
            let _ = std::fs::remove_file(&temp_path);
            return Err(err);
        }

        if dest_path.exists() {
            std::fs::remove_file(dest_path)
                .map_err(|e| format!("Failed to replace existing backup file: {e}"))?;
        }
        std::fs::rename(&temp_path, dest_path)
            .map_err(|e| format!("Failed to finalize backup file: {e}"))?;

        let meta = std::fs::metadata(dest_path)
            .map_err(|e| format!("Backup created, but failed reading file size: {e}"))?;
        Ok(meta.len())
    }

    pub fn restore_from_path(&self, backup_path: &Path) -> Result<(), String> {
        if !backup_path.is_file() {
            return Err("Selected backup path does not exist or is not a file.".to_string());
        }

        let src_conn = Connection::open_with_flags(backup_path, OpenFlags::SQLITE_OPEN_READ_ONLY)
            .map_err(|e| format!("Unable to open selected SQLite backup: {e}"))?;

        let integrity: String = src_conn
            .query_row("PRAGMA integrity_check(1);", [], |row| row.get(0))
            .map_err(|e| format!("Failed verifying SQLite integrity: {e}"))?;
        if integrity != "ok" {
            return Err(format!("Backup database failed integrity check: {integrity}"));
        }

        let required_tables = [
            "credentials",
            "settings",
            "transfers",
            "transfer_chunks",
            "mtproto_kv",
            "mtproto_dc_options",
            "mtproto_peers",
        ];
        for table in required_tables {
            let exists: Option<String> = src_conn
                .query_row(
                    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?1",
                    params![table],
                    |row| row.get(0),
                )
                .optional()
                .map_err(|e| format!("Failed inspecting backup schema: {e}"))?;
            if exists.is_none() {
                return Err(format!(
                    "Selected file is not a valid telegram-mega database (missing table '{table}')."
                ));
            }
        }

        let mut live_conn = self.lock()?;
        {
            let backup = Backup::new(&src_conn, &mut live_conn)
                .map_err(|e| format!("Failed to initialize database restore: {e}"))?;
            backup
                .run_to_completion(256, Duration::from_millis(5), None)
                .map_err(|e| format!("Failed restoring SQLite database: {e}"))?;
        }
        live_conn
            .execute_batch("PRAGMA foreign_keys = ON; PRAGMA wal_checkpoint(TRUNCATE);")
            .map_err(|e| format!("Failed flushing restored WAL state: {e}"))?;
        drop(live_conn);
        self.ensure_hf_tables()?;
        Ok(())
    }

    pub fn save_hf_credentials(
        &self,
        token: &str,
        skipped: bool,
        username: Option<&str>,
        verified: bool,
    ) -> Result<HfTokenSummary, String> {
        let now = Utc::now().to_rfc3339();
        {
            let conn = self.lock()?;
            conn.execute(
                "INSERT INTO hf_credentials (id, token, skipped, username, verified, updated_at)
                 VALUES (1, ?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT(id) DO UPDATE SET
                   token = excluded.token,
                   skipped = excluded.skipped,
                   username = excluded.username,
                   verified = excluded.verified,
                   updated_at = excluded.updated_at",
                params![
                    token,
                    if skipped { 1 } else { 0 },
                    username,
                    if verified { 1 } else { 0 },
                    now
                ],
            )
            .map_err(|e| format!("Failed to save Hugging Face token: {e}"))?;
        }
        self.get_hf_token_summary()
    }

    pub fn clear_hf_credentials(&self) -> Result<HfTokenSummary, String> {
        {
            let conn = self.lock()?;
            conn.execute("DELETE FROM hf_credentials WHERE id = 1", [])
                .map_err(|e| format!("Failed to clear Hugging Face token: {e}"))?;
        }
        self.get_hf_token_summary()
    }

    pub fn get_hf_credentials(&self) -> Result<Option<StoredHfCredentials>, String> {
        let conn = self.lock()?;
        conn.query_row(
            "SELECT token, skipped, username, verified, updated_at
             FROM hf_credentials WHERE id = 1",
            [],
            |row| {
                Ok(StoredHfCredentials {
                    token: row.get(0)?,
                    skipped: row.get::<_, i64>(1)? != 0,
                    username: row.get(2)?,
                    verified: row.get::<_, i64>(3)? != 0,
                    updated_at: row.get(4)?,
                })
            },
        )
        .optional()
        .map_err(|e| format!("Failed to load Hugging Face credentials: {e}"))
    }

    pub fn get_hf_token_summary(&self) -> Result<HfTokenSummary, String> {
        match self.get_hf_credentials()? {
            Some(creds) => {
                let has_token = !creds.token.trim().is_empty();
                Ok(HfTokenSummary {
                    configured: has_token || creds.skipped,
                    skipped: creds.skipped && !has_token,
                    token_masked: if has_token {
                        mask_hash(&creds.token)
                    } else {
                        String::new()
                    },
                    username: creds.username,
                    verified: creds.verified,
                    updated_at: Some(creds.updated_at),
                })
            }
            None => Ok(HfTokenSummary {
                configured: false,
                skipped: false,
                token_masked: String::new(),
                username: None,
                verified: false,
                updated_at: None,
            }),
        }
    }

    pub fn upsert_hf_job(&self, job: &HfJobRecord) -> Result<(), String> {
        let mut conn = self.lock()?;
        let tx = conn
            .transaction()
            .map_err(|e| format!("Failed to start HF job transaction: {e}"))?;

        tx.execute(
            "INSERT INTO hf_jobs (
                id, repo_id, repo_type, revision, download_scope, storage_mode,
                local_dir, job_dir, peer_id, peer_title,
                total_files, completed_files, failed_files, total_bytes, completed_bytes,
                current_file, current_stage, retry_count, status, error, created_at, updated_at
            ) VALUES (
                ?1, ?2, ?3, ?4, ?5, ?6,
                ?7, ?8, ?9, ?10,
                ?11, ?12, ?13, ?14, ?15,
                ?16, ?17, ?18, ?19, ?20, ?21, ?22
            )
            ON CONFLICT(id) DO UPDATE SET
                completed_files = excluded.completed_files,
                failed_files = excluded.failed_files,
                completed_bytes = excluded.completed_bytes,
                current_file = excluded.current_file,
                current_stage = excluded.current_stage,
                retry_count = excluded.retry_count,
                status = excluded.status,
                error = excluded.error,
                updated_at = excluded.updated_at",
            params![
                job.id,
                job.repo_id,
                job.repo_type,
                job.revision,
                job.download_scope,
                job.storage_mode,
                job.local_dir,
                job.job_dir,
                job.peer_id,
                job.peer_title,
                job.total_files as i64,
                job.completed_files as i64,
                job.failed_files as i64,
                job.total_bytes as i64,
                job.completed_bytes as i64,
                job.current_file,
                job.current_stage,
                job.retry_count as i64,
                job.status,
                job.error,
                job.created_at,
                job.updated_at,
            ],
        )
        .map_err(|e| format!("Failed to upsert HF job: {e}"))?;

        for item in &job.items {
            tx.execute(
                "INSERT INTO hf_queue_items (
                    id, job_id, item_index, relative_path, size_bytes,
                    status, attempts, transfer_id, error, updated_at
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
                ON CONFLICT(id) DO UPDATE SET
                    status = excluded.status,
                    attempts = excluded.attempts,
                    transfer_id = excluded.transfer_id,
                    error = excluded.error,
                    updated_at = excluded.updated_at",
                params![
                    item.id,
                    item.job_id,
                    item.item_index as i64,
                    item.relative_path,
                    item.size_bytes as i64,
                    item.status,
                    item.attempts as i64,
                    item.transfer_id,
                    item.error,
                    item.updated_at,
                ],
            )
            .map_err(|e| format!("Failed to upsert HF queue item: {e}"))?;
        }

        tx.commit()
            .map_err(|e| format!("Failed to commit HF job transaction: {e}"))?;
        Ok(())
    }

    pub fn list_hf_jobs(&self) -> Result<Vec<HfJobRecord>, String> {
        let conn = self.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, repo_id, repo_type, revision, download_scope, storage_mode,
                        local_dir, job_dir, peer_id, peer_title,
                        total_files, completed_files, failed_files, total_bytes, completed_bytes,
                        current_file, current_stage, retry_count, status, error, created_at, updated_at
                 FROM hf_jobs ORDER BY created_at DESC",
            )
            .map_err(|e| format!("Failed to prepare HF jobs query: {e}"))?;

        let rows = stmt
            .query_map([], |row| {
                Ok(HfJobRecord {
                    id: row.get(0)?,
                    repo_id: row.get(1)?,
                    repo_type: row.get(2)?,
                    revision: row.get(3)?,
                    download_scope: row.get(4)?,
                    storage_mode: row.get(5)?,
                    local_dir: row.get(6)?,
                    job_dir: row.get(7)?,
                    peer_id: row.get(8)?,
                    peer_title: row.get(9)?,
                    total_files: row.get::<_, i64>(10)? as usize,
                    completed_files: row.get::<_, i64>(11)? as usize,
                    failed_files: row.get::<_, i64>(12)? as usize,
                    total_bytes: row.get::<_, i64>(13)? as u64,
                    completed_bytes: row.get::<_, i64>(14)? as u64,
                    current_file: row.get(15)?,
                    current_stage: row.get(16)?,
                    retry_count: row.get::<_, i64>(17)? as u32,
                    status: row.get(18)?,
                    error: row.get(19)?,
                    created_at: row.get(20)?,
                    updated_at: row.get(21)?,
                    items: Vec::new(),
                })
            })
            .map_err(|e| format!("Failed to query HF jobs: {e}"))?;

        let mut jobs = Vec::new();
        for row in rows {
            jobs.push(row.map_err(|e| format!("Failed to decode HF job row: {e}"))?);
        }

        let mut item_stmt = conn
            .prepare(
                "SELECT id, job_id, item_index, relative_path, size_bytes,
                        status, attempts, transfer_id, error, updated_at
                 FROM hf_queue_items WHERE job_id = ?1 ORDER BY item_index ASC",
            )
            .map_err(|e| format!("Failed to prepare HF queue item query: {e}"))?;

        for job in &mut jobs {
            let item_rows = item_stmt
                .query_map(params![&job.id], |row| {
                    Ok(HfQueueItemRecord {
                        id: row.get(0)?,
                        job_id: row.get(1)?,
                        item_index: row.get::<_, i64>(2)? as usize,
                        relative_path: row.get(3)?,
                        size_bytes: row.get::<_, i64>(4)? as u64,
                        status: row.get(5)?,
                        attempts: row.get::<_, i64>(6)? as u32,
                        transfer_id: row.get(7)?,
                        error: row.get(8)?,
                        updated_at: row.get(9)?,
                    })
                })
                .map_err(|e| format!("Failed to query HF queue items: {e}"))?;
            for item in item_rows {
                job.items
                    .push(item.map_err(|e| format!("Failed to decode HF queue item: {e}"))?);
            }
        }

        Ok(jobs)
    }

    pub fn get_hf_job(&self, job_id: &str) -> Result<Option<HfJobRecord>, String> {
        let all = self.list_hf_jobs()?;
        Ok(all.into_iter().find(|j| j.id == job_id))
    }

    pub fn purge_hf_queue_items(&self, job_id: &str) -> Result<(), String> {
        let conn = self.lock()?;
        conn.execute(
            "DELETE FROM hf_queue_items WHERE job_id = ?1",
            params![job_id],
        )
        .map_err(|e| format!("Failed to purge temp HF queue items: {e}"))?;
        Ok(())
    }

    pub fn delete_hf_job(&self, job_id: &str) -> Result<(), String> {
        let conn = self.lock()?;
        conn.execute("DELETE FROM hf_jobs WHERE id = ?1", params![job_id])
            .map_err(|e| format!("Failed to delete HF job: {e}"))?;
        Ok(())
    }

    pub fn clear_finished_hf_jobs(&self) -> Result<(), String> {
        let conn = self.lock()?;
        conn.execute(
            "DELETE FROM hf_jobs WHERE status IN ('completed', 'failed', 'cancelled')",
            [],
        )
        .map_err(|e| format!("Failed to clear finished HF jobs: {e}"))?;
        Ok(())
    }

    pub fn load_session_data(&self) -> Result<SessionData, String> {
        let conn = self.lock()?;
        let mut data = SessionData::default();

        if let Some(home_dc_str) = conn
            .query_row(
                "SELECT value FROM mtproto_kv WHERE key = 'home_dc'",
                [],
                |row| row.get::<_, String>(0),
            )
            .optional()
            .map_err(|e| format!("Failed to read home_dc: {e}"))?
            && let Ok(home_dc) = home_dc_str.parse::<i32>()
        {
            data.home_dc = home_dc;
        }

        if let Some(updates_json) = conn
            .query_row(
                "SELECT value FROM mtproto_kv WHERE key = 'updates_state'",
                [],
                |row| row.get::<_, String>(0),
            )
            .optional()
            .map_err(|e| format!("Failed to read updates_state: {e}"))?
            && let Ok(updates_state) = serde_json::from_str::<UpdatesState>(&updates_json)
        {
            data.updates_state = updates_state;
        }

        let mut dc_stmt = conn
            .prepare("SELECT dc_id, payload FROM mtproto_dc_options")
            .map_err(|e| format!("Failed to prepare dc_options query: {e}"))?;
        let dc_rows = dc_stmt
            .query_map([], |row| {
                Ok((row.get::<_, i32>(0)?, row.get::<_, String>(1)?))
            })
            .map_err(|e| format!("Failed to read dc_options: {e}"))?;
        for row in dc_rows {
            let (dc_id, payload) = row.map_err(|e| format!("Failed to decode dc_option: {e}"))?;
            if let Ok(opt) = serde_json::from_str::<DcOption>(&payload) {
                data.dc_options.insert(dc_id, opt);
            }
        }

        let mut peer_stmt = conn
            .prepare("SELECT payload FROM mtproto_peers")
            .map_err(|e| format!("Failed to prepare peers query: {e}"))?;
        let peer_rows = peer_stmt
            .query_map([], |row| row.get::<_, String>(0))
            .map_err(|e| format!("Failed to read peers: {e}"))?;
        for row in peer_rows {
            let payload = row.map_err(|e| format!("Failed to decode peer: {e}"))?;
            if let Ok(info) = serde_json::from_str::<PeerInfo>(&payload) {
                data.peer_infos.insert(info.id(), info);
            }
        }

        Ok(data)
    }

    fn save_home_dc(&self, dc_id: i32) -> Result<(), String> {
        let conn = self.lock()?;
        conn.execute(
            "INSERT OR REPLACE INTO mtproto_kv (key, value) VALUES ('home_dc', ?1)",
            params![dc_id.to_string()],
        )
        .map_err(|e| format!("Failed to save home_dc: {e}"))?;
        Ok(())
    }

    fn save_dc_option(&self, dc_option: &DcOption) -> Result<(), String> {
        let payload = serde_json::to_string(dc_option)
            .map_err(|e| format!("Failed to serialize dc_option: {e}"))?;
        let conn = self.lock()?;
        conn.execute(
            "INSERT OR REPLACE INTO mtproto_dc_options (dc_id, payload) VALUES (?1, ?2)",
            params![dc_option.id, payload],
        )
        .map_err(|e| format!("Failed to save dc_option: {e}"))?;
        Ok(())
    }

    fn save_peer(&self, peer_info: &PeerInfo) -> Result<(), String> {
        let peer_id = peer_info.id().bot_api_dialog_id_unchecked();
        let is_self = matches!(
            peer_info,
            PeerInfo::User {
                is_self: Some(true),
                ..
            }
        );
        let payload = serde_json::to_string(peer_info)
            .map_err(|e| format!("Failed to serialize peer_info: {e}"))?;
        let conn = self.lock()?;
        conn.execute(
            "INSERT OR REPLACE INTO mtproto_peers (peer_id, is_self, payload) VALUES (?1, ?2, ?3)",
            params![peer_id, if is_self { 1 } else { 0 }, payload],
        )
        .map_err(|e| format!("Failed to save peer_info: {e}"))?;
        Ok(())
    }

    fn save_updates_state(&self, updates_state: &UpdatesState) -> Result<(), String> {
        let payload = serde_json::to_string(updates_state)
            .map_err(|e| format!("Failed to serialize updates_state: {e}"))?;
        let conn = self.lock()?;
        conn.execute(
            "INSERT OR REPLACE INTO mtproto_kv (key, value) VALUES ('updates_state', ?1)",
            params![payload],
        )
        .map_err(|e| format!("Failed to save updates_state: {e}"))?;
        Ok(())
    }
}

fn mask_hash(hash: &str) -> String {
    if hash.len() <= 8 {
        "********".to_string()
    } else {
        format!("{}...{}", &hash[..4], &hash[hash.len() - 4..])
    }
}

fn sanitize_plugin_ids(ids: Vec<String>) -> Vec<String> {
    let mut seen = Vec::with_capacity(ids.len());
    for raw in ids {
        let trimmed = raw.trim();
        if !trimmed.is_empty() && !seen.iter().any(|existing| existing == trimmed) {
            seen.push(trimmed.to_string());
        }
    }
    seen
}

#[derive(Debug)]
pub struct AppSessionError(pub String);

impl fmt::Display for AppSessionError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}", self.0)
    }
}

impl std::error::Error for AppSessionError {}

/// SQLite-backed `grammers_session::Session` persisted inside `telegram_mega.db`.
pub struct AppSession {
    db: AppDatabase,
    cache: Mutex<SessionData>,
}

impl AppSession {
    pub fn open(db: AppDatabase) -> Result<Self, String> {
        let data = db.load_session_data()?;
        Ok(Self {
            db,
            cache: Mutex::new(data),
        })
    }

    fn lock_cache(&self) -> Result<std::sync::MutexGuard<'_, SessionData>, AppSessionError> {
        self.cache
            .lock()
            .map_err(|_| AppSessionError("Session cache lock poisoned".to_string()))
    }
}

impl Session for AppSession {
    type Error = AppSessionError;

    fn home_dc_id(&self) -> Result<i32, Self::Error> {
        Ok(self.lock_cache()?.home_dc)
    }

    fn set_home_dc_id(&self, dc_id: i32) -> BoxFuture<'_, Result<(), Self::Error>> {
        Box::pin(async move {
            self.lock_cache()?.home_dc = dc_id;
            self.db.save_home_dc(dc_id).map_err(AppSessionError)?;
            Ok(())
        })
    }

    fn dc_option(&self, dc_id: i32) -> Result<Option<DcOption>, Self::Error> {
        Ok(self.lock_cache()?.dc_options.get(&dc_id).cloned())
    }

    fn set_dc_option(&self, dc_option: &DcOption) -> BoxFuture<'_, Result<(), Self::Error>> {
        let dc_option = dc_option.clone();
        Box::pin(async move {
            self.lock_cache()?
                .dc_options
                .insert(dc_option.id, dc_option.clone());
            self.db
                .save_dc_option(&dc_option)
                .map_err(AppSessionError)?;
            Ok(())
        })
    }

    fn peer(&self, peer: PeerId) -> BoxFuture<'_, Result<Option<PeerInfo>, Self::Error>> {
        Box::pin(async move {
            let cache = self.lock_cache()?;
            if peer == PeerId::self_user() {
                return Ok(cache
                    .peer_infos
                    .values()
                    .find(|info| {
                        matches!(
                            info,
                            PeerInfo::User {
                                is_self: Some(true),
                                ..
                            }
                        )
                    })
                    .cloned());
            }
            Ok(cache.peer_infos.get(&peer).cloned())
        })
    }

    fn cache_peer(&self, peer: PeerInfo) -> BoxFuture<'_, Result<(), Self::Error>> {
        Box::pin(async move {
            let merged = {
                let mut cache = self.lock_cache()?;
                let entry = cache
                    .peer_infos
                    .entry(peer.id())
                    .or_insert_with(|| peer.clone());
                entry.extend_info(&peer);
                entry.clone()
            };
            self.db.save_peer(&merged).map_err(AppSessionError)?;
            Ok(())
        })
    }

    fn updates_state(&self) -> BoxFuture<'_, Result<UpdatesState, Self::Error>> {
        Box::pin(async move { Ok(self.lock_cache()?.updates_state.clone()) })
    }

    fn set_update_state(&self, update: UpdateState) -> BoxFuture<'_, Result<(), Self::Error>> {
        Box::pin(async move {
            let snapshot = {
                let mut cache = self.lock_cache()?;
                match update {
                    UpdateState::All(updates_state) => {
                        cache.updates_state = updates_state;
                    }
                    UpdateState::Primary { pts, date, seq } => {
                        cache.updates_state.pts = pts;
                        cache.updates_state.date = date;
                        cache.updates_state.seq = seq;
                    }
                    UpdateState::Secondary { qts } => {
                        cache.updates_state.qts = qts;
                    }
                    UpdateState::Channel { id, pts } => {
                        cache.updates_state.channels.retain(|c| c.id != id);
                        cache.updates_state.channels.push(ChannelState { id, pts });
                    }
                }
                cache.updates_state.clone()
            };
            self.db
                .save_updates_state(&snapshot)
                .map_err(AppSessionError)?;
            Ok(())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn persists_plugin_settings_and_sanitizes_ids() {
        let mut db_path = std::env::temp_dir();
        let unique = format!(
            "telegram_mega_test_{}_{}.db",
            std::process::id(),
            Utc::now().timestamp_nanos_opt().unwrap_or_default()
        );
        db_path.push(&unique);

        let db = AppDatabase::open(&db_path, "C:/Downloads", "C:/Staging")
            .expect("open temp sqlite db");

        let initial = db.get_settings().expect("read initial settings");
        assert!(!initial.plugins_enabled);
        assert!(initial.disabled_plugin_ids.is_empty());

        let updated = db
            .save_settings(&AppSettings {
                plugins_enabled: true,
                disabled_plugin_ids: vec![
                    " storage-insights ".to_string(),
                    "".to_string(),
                    "storage-insights".to_string(),
                    "archive-ledger-inspector".to_string(),
                ],
                ..initial
            })
            .expect("save plugin settings");

        assert!(updated.plugins_enabled);
        assert_eq!(
            updated.disabled_plugin_ids,
            vec![
                "storage-insights".to_string(),
                "archive-ledger-inspector".to_string()
            ]
        );

        drop(db);
        let _ = std::fs::remove_file(&db_path);
        let _ = std::fs::remove_file(db_path.with_extension("db-wal"));
        let _ = std::fs::remove_file(db_path.with_extension("db-shm"));
    }
}
