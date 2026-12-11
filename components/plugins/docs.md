# components/plugins Documentation

This folder contains the UI components that configure, list, and host modular plugins.

## Files

- `plugin-launcher-menu.tsx`: Dock dropdown launcher (`PluginLauncherMenu`) rendered in `FloatingDock` when `settings.pluginsEnabled` is enabled, listing enabled plugins grouped by category via `@/components/ui/dropdown-menu` (`DropdownMenuTrigger`, `DropdownMenu`, `DropdownMenuGroup`, `DropdownMenuLabel`, `DropdownMenuItem`, `DropdownMenuSeparator`, `DropdownMenuShortcut`). Created for the dock plugins menu.
- `plugin-dialog-host.tsx`: Modal host (`PluginDialogHost`) mounted in `CloudDriveApp` that renders the active `kind: "dialog"` plugin panel inside `@/components/ui/dialog`. Created to run dialog-based plugins cleanly without cluttering workspace tabs.
- `plugin-view-host.tsx`: Full-workspace host (`PluginViewHost`) mounted in `CloudDriveApp` that renders the active `kind: "view"` plugin (such as `Hugging Face`). Created for rich multi-step plugins.
- `plugins-settings-card.tsx`: Settings panel card (`PluginsSettingsCard`) allowing users to toggle the master `Enable Plugins in Dock` switch, inspect all registered plugins dynamically, and toggle individual plugins on/off in SQLite. Created for Settings plugin management.
- `hugging-face/`: Hugging Face -> Telegram bridge UI (`HuggingFacePluginView`, `HfTokenSetup`, `HfRepoWizard`, `HfDownloadingPanel`, `HfManagePanel`). See `components/plugins/hugging-face/docs.md`.
