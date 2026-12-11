# src-tauri Documentation

This folder contains the Tauri v2 Rust backend configuration, capabilities, SQLite persistence, streaming Zstd chunk engine, MTProto client manager, WebSocket server, and system tray.

## Files

- `tauri.conf.json`: Main Tauri v2 configuration (`productName`, Next.js `bun dev` / `bun build` hooks, `frontendDist: "../out"`, bundle icons, and main window configuration with `"decorations": false` for the custom titlebar). Updated for frameless custom titlebar.
- `capabilities/default.json`: Tauri v2 ACL capability definition for `main`, enabling window controls plus permissions for `opener`, `dialog`, `fs` (`$APPDATA/**`, `$APPCACHE/**`, `$DOWNLOAD/**`, `$HOME/**`), `websocket`, `shell`, `upload`, and `http` (`my.telegram.org`, `core.telegram.org`, `api.telegram.org`, `telegram.org`). Updated when integrating all plugins.
- `Cargo.toml` / `Cargo.lock` / `build.rs`: Rust crate manifest configuring Tauri v2 (`tray-icon` feature), all 8 plugins, `grammers-*` (`0.12.0`), `rusqlite` (`0.44.0` bundled + backup), `zstd` (`0.14.5`), `tokio-tungstenite` (`0.30.0`), `sha2`, and `md5`.
- `src/main.rs`: Desktop binary entry point generated during `init`.
- `src/lib.rs`: Tauri builder initializing `single-instance` first, all plugins (`opener`, `websocket`, `fs`, `shell`, `upload`, `http`, `dialog`), `AppState`, system tray (`tray::setup_tray`), close-to-tray handling (`WindowEvent::CloseRequested`), and startup MTProto session restoration.
- `src/models.rs`: Shared Serde models (`AuthPhase`, `AppSettings`, `TransferRecord`, `TransferChunkRecord`, `DialogSummary`, `BootstrapState`, `WsEvent`, `TelegramManifestCaption`, `DEFAULT_CHUNK_SIZE_MIB = 1900`). Created for IPC/DB/WS schemas.
- `src/db.rs`: `AppDatabase` (`rusqlite` WAL SQLite store for credentials, settings, transfers, and chunks, plus `backup_to_path` / `restore_from_path` using SQLite Online Backup API + integrity/schema verification) and `AppSession` implementing `grammers_session::Session` persisted in `telegram_mega.db` (`mtproto_kv`, `mtproto_dc_options`, `mtproto_peers`). Created for SQLite credential, session, and transfer storage.
- `src/compression.rs`: Streaming filesystem Zstd compressor/splitter (`compress_and_split_file`) and SHA-256-verifying streaming decompressor (`decompress_and_join_chunks`) using fixed `1 MiB` buffers and staging directories without loading full files in memory. Created for `<= 1.9 GB` chunk processing.
- `src/telegram.rs`: `TelegramManager` wrapping `grammers-client` / `grammers-mtsender` auth (`save_api_and_request_code`, `submit_login_code`, `submit_2fa_password`, session restore), dialog title caching (`resolve_peer_title`), Saved Messages / dialog upload (`SaveBigFilePart` 4-worker parallel streaming from disk + `[telegram-mega:v1]` manifest captions), chunked download & decompression, Telegram manifest sync, cancellation, and live DB backup/restore session reload. Created for MTProto integration.
- `src/ws.rs`: Embedded localhost `tokio-tungstenite` WebSocket broadcast hub (`WsHub`) delivering real-time transfer, compression, auth, sync, and log events to `@tauri-apps/plugin-websocket`. Created for real-time updates.
- `src/tray.rs`: System tray icon and menu (`Show telegram-mega`, `Minimize to Tray`, `Quit`) plus window focus helper (`show_main_window`). Created for reliability and background operation.
- `src/commands.rs`: All 17 Tauri `#[tauri::command]` handlers exposed to the Next.js frontend (including `backup_database` and `restore_database`). Created for IPC.
- `icons/` & `gen/schemas/`: Application icons and auto-generated Tauri capability schemas.
