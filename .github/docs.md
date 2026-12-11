# .github Documentation

This folder contains GitHub Actions CI/CD workflows for building and publishing release installers.

## Files

- `workflows/release.yml`: Tag-triggered (`v*`, e.g. `v1`, `v0.1`) GitHub Actions workflow running on `windows-latest` with Bun (`oven-sh/setup-bun@v2`), Rust stable (`dtolnay/rust-toolchain@stable`), `Swatinem/rust-cache@v2`, and `actions/cache@v5`. Builds Windows `.msi` and NSIS `.exe` installers via `bun run tauri build --ci --target x86_64-pc-windows-msvc --bundles msi,nsis`, uploads workflow artifacts (`actions/upload-artifact@v7`), and creates/updates the corresponding GitHub Release via `gh release` so installers are directly downloadable from the repository Releases page. Created for automated tag-based Windows installer releases.
