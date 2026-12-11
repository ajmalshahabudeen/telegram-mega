# components/views Documentation

This folder contains the main workspace view panels rendered inside `CloudDriveApp`.

## Files

- `upload-view.tsx`: Streaming upload workspace (`UploadView`) using `pickUploadFile()` (`plugin-dialog` + `plugin-fs` `stat` without loading file contents into JS RAM), showing estimated Zstd `<= 1.9 GB` chunk counts, persistent Default Destination Chat selector (auto-saved to SQLite and passed by ID + title into `uploadFile`), and live WebSocket upload progress cards with cancel controls and accurate chat names. Created for chunked uploads.
- `download-view.tsx`: Cloud files & download workspace (`DownloadView`) listing indexed SQLite / Telegram `[telegram-mega:v1]` archives, defaulting manifest sync to the persisted Destination Chat, triggering Telegram sync (`syncFromTelegram`), selecting save destinations via `pickSaveDestination()`, and displaying live download/Zstd decompression progress cards. Created for archive browsing and downloads.
- `history-view.tsx`: Persistent transfer ledger (`HistoryView`) with shadcn `Tabs` filtering (`All`, `Uploads`, `Downloads`), status/chunk badges, Explorer reveal (`revealInExplorer`), cancellation, and SQLite record deletion. Created for transfer history tracking.
- `settings-view.tsx`: Account & engine configuration panel (`SettingsView`) displaying signed-in Telegram account info, sign-out / credential reset actions, Default Destination Chat selector, `chunkSizeMib` (`100–1900 MiB`), Zstd level, default download/staging directory pickers, `minimizeToTray` switch, `PluginsSettingsCard` for enabling/managing plugins, atomic SQLite Database Backup & Restore (`backupDbToFile` / `restoreDbFromFile` with destructive overwrite `Alert` + `AlertDialog` confirmation), Telegram HTTP diagnostics (`checkTelegramPortalStatus`), and real-time WebSocket event logs. Created for app configuration and diagnostics.
