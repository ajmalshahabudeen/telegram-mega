use serde::{Deserialize, Serialize};

/// 1.9 GiB in bytes (3,800 × 512 KiB parts), safely below Telegram's
/// 2,000 MiB (4,000 parts) standard file upload ceiling.
pub const DEFAULT_CHUNK_SIZE_MIB: u64 = 1900;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AuthPhase {
    NeedsApi,
    Connecting,
    AwaitingCode,
    AwaitingPassword,
    Authorized,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserSummary {
    pub id: i64,
    pub first_name: String,
    pub username: Option<String>,
    pub phone: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CredentialsSummary {
    pub api_id: i32,
    pub api_hash_masked: String,
    pub phone: String,
    pub authorized: bool,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredCredentials {
    pub api_id: i32,
    pub api_hash: String,
    pub phone: String,
    pub user_id: Option<i64>,
    pub username: Option<String>,
    pub first_name: Option<String>,
    pub authorized: bool,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub chunk_size_mib: u64,
    pub compression_level: i32,
    pub download_dir: String,
    pub staging_dir: String,
    pub minimize_to_tray: bool,
    pub target_peer_id: i64,
    pub target_peer_title: String,
    #[serde(default)]
    pub plugins_enabled: bool,
    #[serde(default)]
    pub disabled_plugin_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferChunkRecord {
    pub id: String,
    pub transfer_id: String,
    pub chunk_index: usize,
    pub chunk_name: String,
    pub chunk_size: u64,
    pub sha256: String,
    pub telegram_message_id: Option<i32>,
    pub peer_id: i64,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferRecord {
    pub id: String,
    pub kind: String,
    pub file_name: String,
    pub source_path: Option<String>,
    pub dest_path: Option<String>,
    pub original_size: u64,
    pub compressed_size: u64,
    pub compression_level: i32,
    pub chunk_count: usize,
    pub completed_chunks: usize,
    pub status: String,
    pub progress: f64,
    pub bytes_transferred: u64,
    pub speed_bps: f64,
    pub stage_label: String,
    pub sha256: Option<String>,
    pub peer_id: i64,
    pub peer_title: String,
    pub error: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub chunks: Vec<TransferChunkRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DialogSummary {
    pub peer_id: i64,
    pub title: String,
    pub kind: String,
    pub username: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HfTokenSummary {
    pub configured: bool,
    pub skipped: bool,
    pub token_masked: String,
    pub username: Option<String>,
    pub verified: bool,
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredHfCredentials {
    pub token: String,
    pub skipped: bool,
    pub username: Option<String>,
    pub verified: bool,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HfCliStatus {
    pub available: bool,
    pub executable: Option<String>,
    pub version: Option<String>,
    pub supports_modern_cache: bool,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HfRepoFile {
    pub path: String,
    pub size: u64,
    pub oid: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HfRepoScanResult {
    pub repo_id: String,
    pub repo_type: String,
    pub revision: String,
    pub is_private: bool,
    pub is_gated: bool,
    pub total_files: usize,
    pub total_size_bytes: u64,
    pub files: Vec<HfRepoFile>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HfStorageEstimate {
    pub local_dir: String,
    pub available_disk_bytes: u64,
    pub total_disk_bytes: u64,
    pub total_files: usize,
    pub total_required_bytes: u64,
    pub largest_file_bytes: u64,
    pub estimated_save_storage_peak_bytes: u64,
    pub estimated_normal_peak_bytes: u64,
    pub save_storage_fits: bool,
    pub normal_fits: bool,
    pub disk_space_saved_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HfQueueItemRecord {
    pub id: String,
    pub job_id: String,
    pub item_index: usize,
    pub relative_path: String,
    pub size_bytes: u64,
    pub status: String,
    pub attempts: u32,
    pub transfer_id: Option<String>,
    pub error: Option<String>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HfJobRecord {
    pub id: String,
    pub repo_id: String,
    pub repo_type: String,
    pub revision: String,
    pub download_scope: String,
    pub storage_mode: String,
    pub local_dir: String,
    pub job_dir: String,
    pub peer_id: i64,
    pub peer_title: String,
    pub total_files: usize,
    pub completed_files: usize,
    pub failed_files: usize,
    pub total_bytes: u64,
    pub downloaded_bytes: u64,
    pub completed_bytes: u64,
    pub progress: f64,
    pub speed_bps: f64,
    pub current_file: Option<String>,
    pub current_stage: String,
    pub retry_count: u32,
    pub status: String,
    pub error: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub items: Vec<HfQueueItemRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HfCacheSummary {
    pub staging_dir: String,
    pub staging_bytes: u64,
    pub staging_file_count: usize,
    pub system_cache_output: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppProcessInfo {
    pub pid: u32,
    pub os: String,
    pub arch: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BootstrapState {
    pub auth_phase: AuthPhase,
    pub credentials: Option<CredentialsSummary>,
    pub user: Option<UserSummary>,
    pub two_fa_hint: Option<String>,
    pub mtproto_connected: bool,
    pub ws_url: String,
    pub settings: AppSettings,
    pub transfers: Vec<TransferRecord>,
    pub cloud_files: Vec<TransferRecord>,
    pub dialogs: Vec<DialogSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum WsEvent {
    Connected {
        auth_phase: AuthPhase,
        mtproto_connected: bool,
        timestamp: String,
    },
    AuthUpdated {
        auth_phase: AuthPhase,
        mtproto_connected: bool,
        user: Option<UserSummary>,
        two_fa_hint: Option<String>,
        message: Option<String>,
    },
    TransferUpdated {
        transfer: TransferRecord,
    },
    TransferProgress {
        transfer_id: String,
        kind: String,
        status: String,
        stage_label: String,
        progress: f64,
        bytes_transferred: u64,
        total_bytes: u64,
        compressed_size: u64,
        speed_bps: f64,
        chunk_index: usize,
        chunk_count: usize,
    },
    Log {
        level: String,
        message: String,
        timestamp: String,
    },
    HfJobUpdated {
        job: HfJobRecord,
    },
    HfJobProgress {
        job_id: String,
        status: String,
        current_file: Option<String>,
        current_stage: String,
        progress: f64,
        downloaded_bytes: u64,
        completed_bytes: u64,
        total_bytes: u64,
        speed_bps: f64,
        completed_files: usize,
    },
    HfTokenUpdated {
        summary: HfTokenSummary,
    },
}

/// Embedded JSON metadata stored in Telegram message captions so uploaded
/// files and multi-part 1.9 GB archives can be discovered and reassembled.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TelegramManifestCaption {
    pub app: String,
    pub version: u8,
    pub transfer_id: String,
    pub file_name: String,
    pub original_size: u64,
    pub total_compressed_size: u64,
    pub compression_level: i32,
    pub source_sha256: String,
    pub chunk_index: usize,
    pub chunk_count: usize,
    pub chunk_name: String,
    pub chunk_size: u64,
    pub chunk_sha256: String,
}

pub const MANIFEST_PREFIX: &str = "[telegram-mega:v1] ";
