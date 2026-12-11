mod commands;
mod compression;
mod db;
mod hf;
mod models;
mod telegram;
mod tray;
mod ws;

use tauri::{Manager, WindowEvent};

use crate::commands::AppState;
use crate::db::AppDatabase;
use crate::hf::HfManager;
use crate::telegram::TelegramManager;
use crate::ws::WsHub;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            tray::show_main_window(app);
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_websocket::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_upload::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }

            let app_data_dir = app.path().app_data_dir()?;
            let app_cache_dir = app.path().app_cache_dir()?;
            let download_dir = app
                .path()
                .download_dir()
                .unwrap_or_else(|_| app_data_dir.clone())
                .join("telegram-mega");
            let staging_dir = app_cache_dir.join("staging");

            let db_path = app_data_dir.join("telegram_mega.db");
            let db = AppDatabase::open(
                &db_path,
                &download_dir.to_string_lossy(),
                &staging_dir.to_string_lossy(),
            )
            .map_err(std::io::Error::other)?;

            let ws = tauri::async_runtime::block_on(WsHub::start())
                .map_err(std::io::Error::other)?;

            let telegram = TelegramManager::new(db.clone(), ws.clone());
            let hf = HfManager::new(db.clone(), ws.clone(), telegram.clone());

            app.manage(AppState {
                db,
                ws,
                telegram: telegram.clone(),
                hf,
            });

            tray::setup_tray(app.handle())?;

            tauri::async_runtime::spawn(async move {
                telegram.try_restore_session().await;
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let state = window.state::<AppState>();
                let minimize_to_tray = state
                    .db
                    .get_settings()
                    .map(|s| s.minimize_to_tray)
                    .unwrap_or(true);
                if minimize_to_tray {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_bootstrap_state,
            commands::get_ws_url,
            commands::save_api_and_request_code,
            commands::submit_login_code,
            commands::submit_2fa_password,
            commands::logout_telegram,
            commands::get_dialogs,
            commands::start_upload,
            commands::start_download,
            commands::cancel_transfer,
            commands::sync_cloud_files,
            commands::get_history,
            commands::delete_transfer_record,
            commands::get_settings,
            commands::update_settings,
            commands::backup_database,
            commands::restore_database,
            commands::hf_get_token_summary,
            commands::hf_save_and_verify_token,
            commands::hf_skip_token_setup,
            commands::hf_clear_token,
            commands::hf_check_cli,
            commands::hf_scan_repo,
            commands::hf_calculate_storage,
            commands::hf_list_jobs,
            commands::hf_start_job,
            commands::hf_retry_job,
            commands::hf_cancel_job,
            commands::hf_delete_job,
            commands::hf_get_cache_summary,
            commands::hf_clear_downloads_and_caches,
            commands::get_app_process_info,
            commands::relaunch_app,
            commands::exit_app,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
