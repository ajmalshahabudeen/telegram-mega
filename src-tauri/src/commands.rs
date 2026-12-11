use std::sync::Arc;

use tauri::State;

use crate::db::AppDatabase;
use crate::hf::HfManager;
use crate::models::{
    AppProcessInfo, AppSettings, AuthPhase, BootstrapState, DialogSummary, HfCacheSummary,
    HfCliStatus, HfJobRecord, HfRepoFile, HfRepoScanResult, HfStorageEstimate, HfTokenSummary,
    TransferRecord,
};
use crate::telegram::TelegramManager;
use crate::ws::WsHub;

pub struct AppState {
    pub db: AppDatabase,
    pub ws: WsHub,
    pub telegram: Arc<TelegramManager>,
    pub hf: Arc<HfManager>,
}

#[tauri::command]
pub async fn get_bootstrap_state(state: State<'_, AppState>) -> Result<BootstrapState, String> {
    state.telegram.get_bootstrap_state().await
}

#[tauri::command]
pub async fn get_ws_url(state: State<'_, AppState>) -> Result<String, String> {
    Ok(state.ws.url().to_string())
}

#[tauri::command]
pub async fn save_api_and_request_code(
    state: State<'_, AppState>,
    api_id: i32,
    api_hash: String,
    phone: String,
) -> Result<AuthPhase, String> {
    state
        .telegram
        .save_api_and_request_code(api_id, api_hash, phone)
        .await
}

#[tauri::command]
pub async fn submit_login_code(
    state: State<'_, AppState>,
    code: String,
) -> Result<AuthPhase, String> {
    state.telegram.submit_login_code(code).await
}

#[tauri::command]
pub async fn submit_2fa_password(
    state: State<'_, AppState>,
    password: String,
) -> Result<AuthPhase, String> {
    state.telegram.submit_2fa_password(password).await
}

#[tauri::command]
pub async fn logout_telegram(
    state: State<'_, AppState>,
    clear_credentials: bool,
) -> Result<(), String> {
    state.telegram.logout(clear_credentials).await
}

#[tauri::command]
pub async fn get_dialogs(state: State<'_, AppState>) -> Result<Vec<DialogSummary>, String> {
    state.telegram.list_dialogs().await
}

#[tauri::command]
pub async fn start_upload(
    state: State<'_, AppState>,
    source_path: String,
    target_peer_id: Option<i64>,
    target_peer_title: Option<String>,
) -> Result<TransferRecord, String> {
    state
        .telegram
        .start_upload(source_path, target_peer_id, target_peer_title)
        .await
}

#[tauri::command]
pub async fn start_download(
    state: State<'_, AppState>,
    source_transfer_id: String,
    dest_path: String,
) -> Result<TransferRecord, String> {
    state
        .telegram
        .start_download(source_transfer_id, dest_path)
        .await
}

#[tauri::command]
pub async fn cancel_transfer(
    state: State<'_, AppState>,
    transfer_id: String,
) -> Result<(), String> {
    state.telegram.cancel_transfer(&transfer_id).await
}

#[tauri::command]
pub async fn sync_cloud_files(
    state: State<'_, AppState>,
    target_peer_id: Option<i64>,
    target_peer_title: Option<String>,
) -> Result<Vec<TransferRecord>, String> {
    state
        .telegram
        .sync_cloud_files(target_peer_id, target_peer_title)
        .await
}

#[tauri::command]
pub async fn get_history(state: State<'_, AppState>) -> Result<Vec<TransferRecord>, String> {
    state.db.list_transfers(None)
}

#[tauri::command]
pub async fn delete_transfer_record(
    state: State<'_, AppState>,
    transfer_id: String,
) -> Result<(), String> {
    state.db.delete_transfer(&transfer_id)
}

#[tauri::command]
pub async fn get_settings(state: State<'_, AppState>) -> Result<AppSettings, String> {
    state.db.get_settings()
}

#[tauri::command]
pub async fn update_settings(
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<AppSettings, String> {
    state.db.save_settings(&settings)
}

#[tauri::command]
pub async fn backup_database(
    state: State<'_, AppState>,
    dest_path: String,
) -> Result<u64, String> {
    state.telegram.backup_database(dest_path)
}

#[tauri::command]
pub async fn restore_database(
    state: State<'_, AppState>,
    source_path: String,
) -> Result<BootstrapState, String> {
    state.telegram.restore_database(source_path).await
}

#[tauri::command]
pub async fn hf_get_token_summary(state: State<'_, AppState>) -> Result<HfTokenSummary, String> {
    state.hf.get_token_summary()
}

#[tauri::command]
pub async fn hf_save_and_verify_token(
    state: State<'_, AppState>,
    token: String,
) -> Result<HfTokenSummary, String> {
    state.hf.save_and_verify_token(token).await
}

#[tauri::command]
pub async fn hf_skip_token_setup(state: State<'_, AppState>) -> Result<HfTokenSummary, String> {
    state.hf.skip_token_setup()
}

#[tauri::command]
pub async fn hf_clear_token(state: State<'_, AppState>) -> Result<HfTokenSummary, String> {
    state.hf.clear_token()
}

#[tauri::command]
pub async fn hf_check_cli(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<HfCliStatus, String> {
    Ok(state.hf.check_cli(&app).await)
}

#[tauri::command]
pub async fn hf_scan_repo(
    state: State<'_, AppState>,
    repo_input: String,
    repo_type: Option<String>,
    revision: Option<String>,
) -> Result<HfRepoScanResult, String> {
    state.hf.scan_repo(repo_input, repo_type, revision).await
}

#[tauri::command]
pub async fn hf_calculate_storage(
    state: State<'_, AppState>,
    local_dir: String,
    files: Vec<HfRepoFile>,
) -> Result<HfStorageEstimate, String> {
    state.hf.calculate_storage(local_dir, files).await
}

#[tauri::command]
pub async fn hf_list_jobs(state: State<'_, AppState>) -> Result<Vec<HfJobRecord>, String> {
    state.hf.list_jobs()
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn hf_start_job(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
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
    state
        .hf
        .start_job(
            app,
            repo_id,
            repo_type,
            revision,
            download_scope,
            storage_mode,
            local_dir,
            files,
            target_peer_id,
            target_peer_title,
        )
        .await
}

#[tauri::command]
pub async fn hf_retry_job(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    job_id: String,
) -> Result<HfJobRecord, String> {
    state.hf.retry_job(app, job_id).await
}

#[tauri::command]
pub async fn hf_cancel_job(state: State<'_, AppState>, job_id: String) -> Result<(), String> {
    state.hf.cancel_job(&job_id).await
}

#[tauri::command]
pub async fn hf_delete_job(state: State<'_, AppState>, job_id: String) -> Result<(), String> {
    state.hf.delete_job(&job_id).await
}

#[tauri::command]
pub async fn hf_get_cache_summary(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<HfCacheSummary, String> {
    state.hf.get_cache_summary(&app).await
}

#[tauri::command]
pub async fn hf_clear_downloads_and_caches(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    prune_system_cache: bool,
) -> Result<HfCacheSummary, String> {
    state
        .hf
        .clear_downloads_and_caches(&app, prune_system_cache)
        .await
}

#[tauri::command]
pub async fn get_app_process_info() -> Result<AppProcessInfo, String> {
    Ok(AppProcessInfo {
        pid: std::process::id(),
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
    })
}

#[tauri::command]
pub async fn relaunch_app(app: tauri::AppHandle) -> Result<(), String> {
    app.restart();
}

#[tauri::command]
pub async fn exit_app(app: tauri::AppHandle, code: Option<i32>) -> Result<(), String> {
    app.exit(code.unwrap_or(0));
    Ok(())
}
