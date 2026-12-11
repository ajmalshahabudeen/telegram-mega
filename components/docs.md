# components Documentation

This folder contains shared application and UI components.

## Files

- `titlebar.tsx`: Custom Tauri v2 frameless window titlebar (`Titlebar`) with `data-tauri-drag-region`, `/app-icon.png` app logo, borderless `bg-background` styling matching the body, and Phosphor icon controls (`MinusIcon`, `SquareIcon`/`CopyIcon`, `XIcon`) wired to `@tauri-apps/api/window` (`getCurrentWindow()`). Created by the user as a placeholder and implemented for Tauri v2 window customization.
- `smooth-scroll-area.tsx`: Client scroll wrapper (`SmoothScrollArea`) combining `OverlayScrollbarsComponent` (using `os-theme-primary` with transparent track and detached `--primary` pill handle) and `Lenis` (`lerp: 0.08`, `smoothWheel`, `autoRaf`, `allowNestedScroll: "smooth"`), resetting Lenis inertia on scrollbar pointer interaction. Created for smooth desktop scrolling and custom scrollbars.
- `theme-provider.tsx`: Client-side `next-themes` provider (`ThemeProvider`) and `d` keyboard shortcut handler (`ThemeHotkey`) for toggling light/dark themes. Created during project initialization (`init` commit).
- `ui/`: shadcn/ui (`aria-luma` style, `@base-ui/react` / `react-aria-components`, `@phosphor-icons/react`) component primitives created during project initialization (`init` commit).
