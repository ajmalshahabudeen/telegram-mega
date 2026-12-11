# src-tauri Documentation

This folder contains the Tauri v2 Rust backend configuration, capabilities, icons, and entry point.

## Files

- `tauri.conf.json`: Main Tauri v2 configuration (`productName`, Next.js `bun dev` / `bun build` hooks, `frontendDist: "../out"`, bundle icons, and main window configuration with `"decorations": false` for the custom titlebar). Created during `init` and updated for custom titlebar decorations.
- `capabilities/default.json`: Tauri v2 ACL capability definition for the `main` window, enabling `core:default` along with `core:window:allow-close`, `core:window:allow-minimize`, `core:window:allow-toggle-maximize`, and `core:window:allow-start-dragging` for the custom titlebar. Created during `init` and updated for titlebar controls.
- `Cargo.toml` / `Cargo.lock` / `build.rs`: Rust crate manifest and build script generated during `init` and updated with icons.
- `src/main.rs` / `src/lib.rs`: Desktop binary entry point and Tauri builder setup (`tauri_plugin_log` in debug builds) created during `init`.
- `icons/`: Application icon assets generated from `app-icon.png` (`icon added` commit).
- `gen/schemas/`: Auto-generated Tauri capability and configuration JSON schemas.
