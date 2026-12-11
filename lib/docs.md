# lib Documentation

This folder contains shared TypeScript types, formatting utilities, HTTP diagnostics, Tauri command/plugin bindings, and real-time WebSocket helpers.

## Files

- `types.ts`: TypeScript DTO mirrors matching the Rust `src-tauri/src/models.rs` types (`AuthPhase`, `CredentialsSummary`, `AppSettings` including `pluginsEnabled` and `disabledPluginIds`, `DEFAULT_APP_SETTINGS`, `TransferRecord`, `TransferChunkRecord`, `DialogSummary`, `BootstrapState`, plus Hugging Face `Hf*` & `AppProcessInfo` DTOs) and the tagged `WsEvent` union (including `hf_job_updated`, `hf_job_progress`, and `hf_token_updated`). Created for end-to-end IPC and WebSocket type safety.
- `plugins/`: Scalable plugin registry, category metadata, contracts, and built-in plugins (`hugging-face`, `storage-insights`, `archive-ledger-inspector`). See `lib/plugins/docs.md`.
- `dialogs.ts`: Shared `resolveDialogOptions()` helper ensuring `Saved Messages` and any persisted SQLite default Destination Chat remain available in chat selectors before dialogs finish syncing. Created during UX improvements to deduplicate selector option resolution.
- `tauri-api.ts`: Typed wrappers around all Tauri v2 `invoke` commands (including SQLite backup/restore, chat-title-aware upload/sync, Hugging Face token/scan/storage/queue/cache commands, and app process controls `relaunch_app`/`exit_app`/`get_app_process_info`) plus `@tauri-apps/plugin-opener`, `@tauri-apps/plugin-dialog`, `@tauri-apps/plugin-fs` (`stat`, `exists`, `mkdir`, `remove`), `@tauri-apps/plugin-upload`, and `@tauri-apps/plugin-shell`. Created during Tauri backend integration.
- `realtime-ws.ts`: Auto-reconnecting `@tauri-apps/plugin-websocket` client (`connectRealtimeWs`) streaming live Rust `tokio-tungstenite` progress, auth, sync, and log events into the Zustand store. Created for real-time updates.
- `http.ts`: Shared `axios` instance (`httpClient`) and `checkTelegramPortalStatus()` reachability checker routing via `@tauri-apps/plugin-http` when running inside Tauri. Created for client-side HTTP diagnostics.
- `format.ts`: Display formatters (`formatBytes`, `formatSpeed`, `formatDateTime`, `estimateChunkCount`). Created for UI presentation.
- `utils.ts`: Classname helper (`cn`) created during repository initialization.
