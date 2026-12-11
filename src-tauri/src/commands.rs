use std::sync::Arc;

use tauri::State;

use crate::db::AppDatabase;
use crate::models::{
    AppSettings, AuthPhase, BootstrapState, DialogSummary, TransferRecord,
};
use crate::telegram::TelegramManager;
use crate::ws::WsHub;

pub struct AppState {
    pub db: AppDatabase,
    pub ws: WsHub,
    pub telegram: Arc<TelegramManager>,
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
