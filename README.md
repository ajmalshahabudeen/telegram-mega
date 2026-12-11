# telegram-mega

Desktop cloud-drive application built with **Tauri v2**, **Next.js**, **shadcn/ui**, and a **Rust MTProto (`grammers`)** backend that turns Telegram chats into structured, verifiable personal file storage.

## About the App & Uses

`telegram-mega` lets you use your own Telegram account (Saved Messages, private chats, groups, or channels) as high-capacity cloud storage without bot file-size limits or third-party relay servers.

### Key Capabilities

- **Streaming Zstd Compression & Chunking (`<= 1.9 GiB`)**: Compresses and splits large files on the fly using fixed `1 MiB` filesystem buffers (configurable `100–1900 MiB` chunk size and Zstd compression level) so multi-gigabyte files never need to be loaded into RAM.
- **Direct Telegram MTProto Client (`grammers`)**: Connects directly to Telegram using your own `api_id`, `api_hash`, phone number, login code, and optional 2FA password.
- **Manifest Indexing & SHA-256 Verification**: Writes `[telegram-mega:v1]` JSON metadata captions for uploaded chunks so you can scan any destination chat, discover uploaded archives across devices, verify chunk and source SHA-256 checksums, and decompress/reassemble files intact.
- **Real-Time Transfer Workspace**: Local SQLite persistence (`telegram_mega.db`) paired with a localhost WebSocket server provides live compression, upload, download, and decompression progress, transfer history filtering, cancellation, and file explorer reveal.
- **Desktop Ergonomics & Backups**: Includes a custom frameless window titlebar, system tray minimize-to-tray support, light/dark theme toggle (`d` hotkey), and atomic SQLite online backup & restore (`.db` snapshots).

### Common Uses

- **Personal Cold/Cloud Storage**: Archive large backups, videos, disk images, or project bundles into Saved Messages or a dedicated private Telegram channel.
- **Multi-Device Retrieval**: Sync `[telegram-mega:v1]` manifests from any chat on another machine—or restore a backed-up `.db` snapshot—to download and verify previously uploaded files.
- **Organized Destinations**: Set a default destination chat/channel in Upload or Settings while tracking per-chat transfers in the local ledger.

---

## How to Download

Prebuilt Windows installers (`.msi` and `.exe`) are published automatically on every tagged release:

1. Open the **[GitHub Releases](https://github.com/ajmalshahabudeen/telegram-mega/releases)** page.
2. Under the latest release **Assets**, download whichever Windows installer you prefer:
   - **`telegram-mega_<version>_x64-setup.exe`** — NSIS Windows setup installer (recommended for quick per-user installation).
   - **`telegram-mega_<version>_x64_en-US.msi`** — Standard Microsoft Installer package.
3. Run the downloaded `.exe` or `.msi` installer and launch **telegram-mega**.
4. On first launch, sign in with your Telegram phone number and API credentials (`api_id` and `api_hash` from [my.telegram.org/auth](https://my.telegram.org/auth)).

---

## How to Run and Build from This Repo

### Prerequisites

- **[Bun](https://bun.sh/)** (`1.3+`)
- **[Rust](https://www.rust-lang.org/tools/install)** (`1.94+`, `stable` toolchain)
- **Windows Build Dependencies** (for Windows desktop builds):
  - Visual Studio / Microsoft C++ Build Tools (MSVC `x86_64-pc-windows-msvc`)
  - Microsoft Edge WebView2 Runtime (preinstalled on Windows 10/11)

### 1. Clone and Install Dependencies

```sh
git clone https://github.com/ajmalshahabudeen/telegram-mega.git
cd telegram-mega
bun install --frozen-lockfile
```

### 2. Run in Development Mode

Launch the full Tauri desktop app (starts the Next.js dev server automatically and opens the native desktop window):

```sh
bun run tauri dev
```

To run only the Next.js frontend in a browser (without native Tauri backend commands):

```sh
bun run dev
```

### 3. Build Desktop Installers (`.msi` & `.exe`)

Build the production Next.js static export (`out/`) and compile the release Tauri binary + Windows installers:

```sh
bun run tauri build --bundles msi,nsis
```

Generated installers are written to:

- **MSI**: `src-tauri/target/release/bundle/msi/` (`*.msi`)
- **NSIS EXE**: `src-tauri/target/release/bundle/nsis/` (`*-setup.exe`)

To build only the Next.js static frontend (`out/`):

```sh
bun run build
```

### 4. Verification & Formatting Commands

```sh
bun run typecheck
bun run lint
bun run format
cargo check --manifest-path src-tauri/Cargo.toml
```

### 5. Automated CI Releases

Pushing a version tag matching `v*` (for example `v0.1` or `v1`) triggers [`.github/workflows/release.yml`](.github/workflows/release.yml) on `windows-latest` to build both `.msi` and `.exe` installers and publish them to the GitHub Releases page:

```sh
git tag v0.1
git push origin v0.1
```
