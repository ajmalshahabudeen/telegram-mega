# components Documentation

This folder contains shared application and UI components.

## Files

- `auth-screen.tsx`: Telegram MTProto onboarding/auth flow (`AuthScreen`) with SQLite-persisted `api_id`/`api_hash`/`phone` inputs, collapsible "How to get Telegram API" instructions opening `https://my.telegram.org/auth` via `@tauri-apps/plugin-opener`, OTP code entry (`InputOTP`), 2FA cloud password step, and `motion/react` step transitions. Created for the Telegram Cloud Drive core workflow.
- `cloud-drive-app.tsx`: Top-level client workspace coordinator (`CloudDriveApp`) that bootstraps SQLite/MTProto state via Zustand (`useAppStore`), connects the real-time `@tauri-apps/plugin-websocket` listener, switches between `AuthScreen` and the workspace (`UploadView`, `DownloadView`, `HistoryView`, `SettingsView`, or full-screen `PluginViewHost`), and mounts `FloatingDock` and `PluginDialogHost`. Created for the core workflow.
- `floating-dock.tsx`: Fixed bottom floating pill dock (`FloatingDock`) styled strictly with shadcn tokens and animated with `motion/react`, containing Upload, Download, History, Theme Toggle, conditional `PluginLauncherMenu` (shown when `settings.pluginsEnabled` is enabled), and Settings (with a vertically centered `Separator` dividing nav actions from utility actions). Created for navigation, plugin launching, and theme toggling.
- `plugins/`: Plugin UI components (`PluginLauncherMenu`, `PluginDialogHost`, `PluginViewHost`, `PluginsSettingsCard`, `hugging-face/`). See `components/plugins/docs.md`.
- `views/`: Workspace tab panels (`UploadView`, `DownloadView`, `HistoryView`, `SettingsView`). See `components/views/docs.md`.
- `titlebar.tsx`: Custom Tauri v2 frameless window titlebar (`Titlebar`) with `data-tauri-drag-region`, `/app-icon.png` app logo, borderless `bg-background` styling matching the body, and Phosphor icon controls (`MinusIcon`, `SquareIcon`/`CopyIcon`, `XIcon`) wired to `@tauri-apps/api/window` (`getCurrentWindow()`). Created by the user as a placeholder and implemented for Tauri v2 window customization.
- `smooth-scroll-area.tsx`: Client scroll wrapper (`SmoothScrollArea`) combining `OverlayScrollbarsComponent` (using `os-theme-primary` with transparent track and detached `--primary` pill handle) and `Lenis` (`lerp: 0.08`, `smoothWheel`, `autoRaf`, `allowNestedScroll: "smooth"`), resetting Lenis inertia on scrollbar pointer interaction. Created for smooth desktop scrolling and custom scrollbars.
- `theme-provider.tsx`: Client-side `next-themes` provider (`ThemeProvider`) and `d` keyboard shortcut handler (`ThemeHotkey`) for toggling light/dark themes. Created during project initialization (`init` commit).
- `ui/`: shadcn/ui (`aria-luma` style, `@base-ui/react` / `react-aria-components`, `@phosphor-icons/react`) component primitives created during project initialization (`init` commit).
