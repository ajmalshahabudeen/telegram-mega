import { invoke, isTauri } from "@tauri-apps/api/core"

import type {
  AppProcessInfo,
  AppSettings,
  AuthPhase,
  BootstrapState,
  DialogSummary,
  HfCacheSummary,
  HfCliStatus,
  HfJobRecord,
  HfRepoFile,
  HfRepoScanResult,
  HfStorageEstimate,
  HfTokenSummary,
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

export async function removeLocalDirectory(dirPath: string): Promise<void> {
  if (!isTauri() || !dirPath) {
    return
  }
  const { exists, remove } = await import("@tauri-apps/plugin-fs")
  if (await exists(dirPath)) {
    await remove(dirPath, { recursive: true })
  }
}

export async function probeHfCliViaShell(): Promise<string | null> {
  if (!isTauri()) {
    return null
  }
  const { Command } = await import("@tauri-apps/plugin-shell")
  for (const name of ["hf-version", "huggingface-cli-version"]) {
    try {
      const output = await Command.create(name, ["version"]).execute()
      if (output.code === 0) {
        return (output.stdout || output.stderr || "installed").trim()
      }
    } catch {
      // try next CLI candidate
    }
  }
  return null
}

export async function hfGetTokenSummary(): Promise<HfTokenSummary> {
  ensureTauri()
  return invoke<HfTokenSummary>("hf_get_token_summary")
}

export async function hfSaveAndVerifyToken(
  token: string
): Promise<HfTokenSummary> {
  ensureTauri()
  return invoke<HfTokenSummary>("hf_save_and_verify_token", { token })
}

export async function hfSkipTokenSetup(): Promise<HfTokenSummary> {
  ensureTauri()
  return invoke<HfTokenSummary>("hf_skip_token_setup")
}

export async function hfClearToken(): Promise<HfTokenSummary> {
  ensureTauri()
  return invoke<HfTokenSummary>("hf_clear_token")
}

export async function hfCheckCli(): Promise<HfCliStatus> {
  ensureTauri()
  return invoke<HfCliStatus>("hf_check_cli")
}

export async function hfScanRepo(payload: {
  repoInput: string
  repoType?: string
  revision?: string
}): Promise<HfRepoScanResult> {
  ensureTauri()
  return invoke<HfRepoScanResult>("hf_scan_repo", payload)
}

export async function hfCalculateStorage(
  localDir: string,
  files: HfRepoFile[]
): Promise<HfStorageEstimate> {
  ensureTauri()
  return invoke<HfStorageEstimate>("hf_calculate_storage", { localDir, files })
}

export async function hfListJobs(): Promise<HfJobRecord[]> {
  ensureTauri()
  return invoke<HfJobRecord[]>("hf_list_jobs")
}

export async function hfStartJob(payload: {
  repoId: string
  repoType: string
  revision: string
  downloadScope: "repo" | "files"
  storageMode: "save_storage" | "normal"
  localDir: string
  files: HfRepoFile[]
  targetPeerId?: number
  targetPeerTitle?: string
}): Promise<HfJobRecord> {
  ensureTauri()
  return invoke<HfJobRecord>("hf_start_job", payload)
}

export async function hfRetryJob(jobId: string): Promise<HfJobRecord> {
  ensureTauri()
  return invoke<HfJobRecord>("hf_retry_job", { jobId })
}

export async function hfCancelJob(jobId: string): Promise<void> {
  ensureTauri()
  return invoke<void>("hf_cancel_job", { jobId })
}

export async function hfDeleteJob(jobId: string): Promise<void> {
  ensureTauri()
  return invoke<void>("hf_delete_job", { jobId })
}

export async function hfGetCacheSummary(): Promise<HfCacheSummary> {
  ensureTauri()
  return invoke<HfCacheSummary>("hf_get_cache_summary")
}

export async function hfClearDownloadsAndCaches(
  pruneSystemCache: boolean
): Promise<HfCacheSummary> {
  ensureTauri()
  return invoke<HfCacheSummary>("hf_clear_downloads_and_caches", {
    pruneSystemCache,
  })
}

export async function getAppProcessInfo(): Promise<AppProcessInfo> {
  ensureTauri()
  return invoke<AppProcessInfo>("get_app_process_info")
}

export async function relaunchApp(): Promise<void> {
  ensureTauri()
  return invoke<void>("relaunch_app")
}

export async function exitApp(code = 0): Promise<void> {
  ensureTauri()
  return invoke<void>("exit_app", { code })
}
