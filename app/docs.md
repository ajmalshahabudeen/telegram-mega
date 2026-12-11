# app Documentation

This folder contains the Next.js App Router entry points, global styles, and root layout.

## Files

- `layout.tsx`: Root App Router layout (`RootLayout`) loading Google Fonts (`Manrope`, `Geist_Mono`), importing `globals.css`, wrapping the app in `ThemeProvider`, mounting `<Titlebar />` above `<SmoothScrollArea>` for `{children}`, and rendering `<Toaster position="top-right" />` from shadcn/ui (`components/ui/sonner.tsx`). Created during repo `init` and updated for the titlebar, smooth scroll, and Sonner notifications.
- `page.tsx`: Application entry page (`Page`) mounting `<CloudDriveApp />`. Created during repo `init` and updated when building the Telegram Cloud Drive workspace.
- `globals.css`: Tailwind CSS v4 theme tokens (`--background`, `--foreground`, `--primary`, etc.), dark mode variant, base styles, and `.os-scrollbar.os-theme-primary` OverlayScrollbars theme (transparent track, detached rounded `--primary` handle). Created during repository initialization and updated for OverlayScrollbars styling.
- `favicon.ico`: Default application favicon. Created during repository initialization.
