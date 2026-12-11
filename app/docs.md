# app Documentation

This folder contains the Next.js App Router entry points, global styles, and root layout.

## Files

- `layout.tsx`: Root App Router layout (`RootLayout`) loading Google Fonts (`Manrope`, `Geist_Mono`), importing `globals.css`, wrapping the app in `ThemeProvider`, and mounting `<Titlebar />` above the scrollable `{children}` viewport. Updated to render `<Titlebar />`.
- `page.tsx`: Initial template landing page (`Page`). Created during repository initialization (`feat: initial commit` / `init`).
- `globals.css`: Tailwind CSS v4 theme tokens (`--background`, `--foreground`, etc.), dark mode variant, and base styles. Created during repository initialization.
- `favicon.ico`: Default application favicon. Created during repository initialization.
