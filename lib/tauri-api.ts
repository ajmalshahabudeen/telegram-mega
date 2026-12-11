import { invoke, isTauri } from "@tauri-apps/api/core"

import type {
  AppSettings,
  AuthPhase,
  BootstrapState,
  DialogSummary,
  TransferRecord,
} from "@/lib/types"

export interface PickedFileMeta {
  path: string
  name: string
  size: number
}

function ensureTauri(): void {
  if (!isTauri()) {
    throw new Error("This feature requires the Tauri desktop runtime.")
  }
}

export async function openExternalUrl(url: string): Promise<void> {
  if (isTauri()) {
    const { openUrl } = await import("@tauri-apps/plugin-opener")
    await openUrl(url)
    return
  }
  window.open(url, "_blank", "noopener,noreferrer")
}

export async function revealInExplorer(path: string): Promise<void> {
  ensureTauri()
  const { revealItemInDir } = await import("@tauri-apps/plugin-opener")
  await revealItemInDir(path)
}

export async function openLocalPath(path: string): Promise<void> {
  ensureTauri()
  const { openPath } = await import("@tauri-apps/plugin-opener")
  await openPath(path)
}

/**
 * Picks a local file with `@tauri-apps/plugin-dialog` and inspects its byte size
 * via `@tauri-apps/plugin-fs` (`stat`) without loading file contents into memory.
 */
export async function pickUploadFile(): Promise<PickedFileMeta | null> {
  ensureTauri()
  const { open } = await import("@tauri-apps/plugin-dialog")
  const { stat } = await import("@tauri-apps/plugin-fs")

  const selected = await open({
    multiple: false,
    directory: false,
    title: "Select file to compress & upload to Telegram",
  })

  if (!selected || Array.isArray(selected)) {
    return null
  }

  const info = await stat(selected)
  const segments = selected.split(/[\\/]/)
  const name = segments[segments.length - 1] || "file"

  return {
    path: selected,
    name,
    size: info.size,
  }
}

export async function pickSaveDestination(
  defaultFileName: string,
  defaultDir?: string
): Promise<string | null> {
  ensureTauri()
  const { save } = await import("@tauri-apps/plugin-dialog")
  const normalizedBase = defaultDir ? defaultDir.replace(/[\\/]+$/, "") : ""
  const defaultPath = normalizedBase
    ? `${normalizedBase}/${defaultFileName}`
    : defaultFileName

  return save({
    title: "Choose destination for decompressed file",
    defaultPath,
  })
}

export async function pickBackupDestination(
  defaultDir?: string
): Promise<string | null> {
  ensureTauri()
  const { save } = await import("@tauri-apps/plugin-dialog")
  const dateStamp = new Date().toISOString().slice(0, 10)
  const fileName = `telegram-mega-backup-${dateStamp}.db`
  const normalizedBase = defaultDir ? defaultDir.replace(/[\\/]+$/, "") : ""
  const defaultPath = normalizedBase
    ? `${normalizedBase}/${fileName}`
    : fileName

  return save({
    title: "Save SQLite database backup",
    defaultPath,
    filters: [{ name: "SQLite Database", extensions: ["db"] }],
  })
}

export async function pickRestoreDatabaseFile(): Promise<string | null> {
  ensureTauri()
  const { open } = await import("@tauri-apps/plugin-dialog")
  const selected = await open({
    multiple: false,
    directory: false,
    title: "Select telegram-mega SQLite backup (.db) to restore",
    filters: [
      { name: "SQLite Database", extensions: ["db", "sqlite", "sqlite3"] },
    ],
  })
  if (!selected || Array.isArray(selected)) {
    return null
  }
  return selected
}

export async function pickDirectory(title: string): Promise<string | null> {
  ensureTauri()
  const { open } = await import("@tauri-apps/plugin-dialog")
  const selected = await open({
    directory: true,
    multiple: false,
    title,
  })
  if (!selected || Array.isArray(selected)) {
    return null
  }
  return selected
}

export async function ensureDirectoryExists(dirPath: string): Promise<void> {
  if (!isTauri() || !dirPath) {
    return
  }
  const { exists, mkdir } = await import("@tauri-apps/plugin-fs")
  const alreadyExists = await exists(dirPath)
  if (!alreadyExists) {
    await mkdir(dirPath, { recursive: true })
  }
}

export async function runHttpUploadDiagnostics(
  url: string,
  filePath: string
): Promise<string> {
  ensureTauri()
  const { upload } = await import("@tauri-apps/plugin-upload")
  return upload(url, filePath)
}

export async function runShellOpen(target: string): Promise<void> {
  ensureTauri()
  const { open } = await import("@tauri-apps/plugin-shell")
  await open(target)
}

export async function fetchBootstrapState(): Promise<BootstrapState> {
  ensureTauri()
  return invoke<BootstrapState>("get_bootstrap_state")
}

export async function saveApiAndRequestCode(payload: {
  apiId: number
  apiHash: string
  phone: string
}): Promise<AuthPhase> {
  ensureTauri()
  return invoke<AuthPhase>("save_api_and_request_code", payload)
}

export async function submitLoginCode(code: string): Promise<AuthPhase> {
  ensureTauri()
  return invoke<AuthPhase>("submit_login_code", { code })
}

export async function submit2faPassword(password: string): Promise<AuthPhase> {
  ensureTauri()
  return invoke<AuthPhase>("submit_2fa_password", { password })
}

export async function logoutTelegram(clearCredentials: boolean): Promise<void> {
  ensureTauri()
  return invoke<void>("logout_telegram", { clearCredentials })
}

export async function getDialogs(): Promise<DialogSummary[]> {
  ensureTauri()
  return invoke<DialogSummary[]>("get_dialogs")
}

export async function startUpload(
  sourcePath: string,
  targetPeerId?: number,
  targetPeerTitle?: string
): Promise<TransferRecord> {
  ensureTauri()
  return invoke<TransferRecord>("start_upload", {
    sourcePath,
    targetPeerId,
    targetPeerTitle,
  })
}

export async function startDownload(
  sourceTransferId: string,
  destPath: string
): Promise<TransferRecord> {
  ensureTauri()
  return invoke<TransferRecord>("start_download", {
    sourceTransferId,
    destPath,
  })
}

export async function cancelTransfer(transferId: string): Promise<void> {
  ensureTauri()
  return invoke<void>("cancel_transfer", { transferId })
}

export async function syncCloudFiles(
  targetPeerId?: number,
  targetPeerTitle?: string
): Promise<TransferRecord[]> {
  ensureTauri()
  return invoke<TransferRecord[]>("sync_cloud_files", {
    targetPeerId,
    targetPeerTitle,
  })
}

export async function getHistory(): Promise<TransferRecord[]> {
  ensureTauri()
  return invoke<TransferRecord[]>("get_history")
}

export async function deleteTransferRecord(transferId: string): Promise<void> {
  ensureTauri()
  return invoke<void>("delete_transfer_record", { transferId })
}

export async function updateSettings(
  settings: AppSettings
): Promise<AppSettings> {
  ensureTauri()
  return invoke<AppSettings>("update_settings", { settings })
}

export async function backupDatabase(destPath: string): Promise<number> {
  ensureTauri()
  return invoke<number>("backup_database", { destPath })
}

export async function restoreDatabase(
  sourcePath: string
): Promise<BootstrapState> {
  ensureTauri()
  return invoke<BootstrapState>("restore_database", { sourcePath })
}
