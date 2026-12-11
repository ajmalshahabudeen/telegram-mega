# stores Documentation

This folder contains client-side Zustand global state stores.

## Files

- `app-store.ts`: Primary `useAppStore` Zustand store holding bootstrap state, Telegram MTProto auth phase/errors, saved credential summary, dialogs, active/historical `transfers`, indexed `cloudFiles`, `settings`, real-time WebSocket status/logs, `activePluginId`, `activeViewPluginId`, Hugging Face token summary (`hfToken`) & live pipeline jobs (`hfJobs`), persisted settings helpers (`setDefaultDestination`, `setPluginsEnabled`, `togglePluginEnabled`), SQLite DB backup/restore actions (`backupDbToFile`, `restoreDbFromFile`), and WebSocket event reducers (`handleWsEvent`). Created for global application state management.
