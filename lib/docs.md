# lib Documentation

This folder contains shared TypeScript types, formatting utilities, HTTP diagnostics, Tauri command/plugin bindings, and real-time WebSocket helpers.

## Files

- `types.ts`: TypeScript DTO mirrors matching the Rust `src-tauri/src/models.rs` types (`AuthPhase`, `CredentialsSummary`, `AppSettings` including `pluginsEnabled` and `disabledPluginIds`, `DEFAULT_APP_SETTINGS`, `TransferRecord`, `TransferChunkRecord`, `DialogSummary`, `BootstrapState`) and the tagged `WsEvent` union. Created for end-to-end IPC and WebSocket type safety.
- `plugins/`: Scalable plugin registry, category metadata, contracts, and built-in plugins (`storage-insights`, `archive-ledger-inspector`). See `lib/plugins/docs.md`.
- `dialogs.ts`: Shared `resolveDialogOptions()` helper ensuring `Saved Messages` and any persisted SQLite default Destination Chat remain available in chat selectors before dialogs finish syncing. Created during UX improvements to deduplicate selector option resolution.
- `tauri-api.ts`: Typed wrappers around all 17 Tauri v2 `invoke` commands (including `backup_database`, `restore_database`, and chat-title-aware `start_upload` / `sync_cloud_files`) plus `@tauri-apps/plugin-opener`, `@tauri-apps/plugin-dialog` (including DB backup/restore `.db` file pickers), `@tauri-apps/plugin-fs` (`stat`, `exists`, `mkdir` — metadata/dir checks only without loading files into RAM), `@tauri-apps/plugin-upload`, and `@tauri-apps/plugin-shell`. Created during Tauri backend integration.
- `realtime-ws.ts`: Auto-reconnecting `@tauri-apps/plugin-websocket` client (`connectRealtimeWs`) streaming live Rust `tokio-tungstenite` progress, auth, sync, and log events into the Zustand store. Created for real-time updates.
- `http.ts`: Shared `axios` instance (`httpClient`) and `checkTelegramPortalStatus()` reachability checker routing via `@tauri-apps/plugin-http` when running inside Tauri. Created for client-side HTTP diagnostics.
- `format.ts`: Display formatters (`formatBytes`, `formatSpeed`, `formatDateTime`, `estimateChunkCount`). Created for UI presentation.
- `utils.ts`: Classname helper (`cn`) created during repository initialization.
