# app Documentation

This folder contains the Next.js App Router entry points, global styles, and root layout.

## Files

- `layout.tsx`: Root App Router layout (`RootLayout`) loading Google Fonts (`Manrope`, `Geist_Mono`), importing `globals.css`, wrapping the app in `ThemeProvider`, and mounting `<Titlebar />` above `<SmoothScrollArea>` for `{children}`. Updated to render `<Titlebar />` and `<SmoothScrollArea>`.
- `page.tsx`: Initial template landing page (`Page`). Created during repository initialization (`feat: initial commit` / `init`).
- `globals.css`: Tailwind CSS v4 theme tokens (`--background`, `--foreground`, `--primary`, etc.), dark mode variant, base styles, and `.os-scrollbar.os-theme-primary` OverlayScrollbars theme (transparent track, detached rounded `--primary` handle). Created during repository initialization and updated for OverlayScrollbars styling.
- `favicon.ico`: Default application favicon. Created during repository initialization.
