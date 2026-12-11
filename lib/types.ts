export type AuthPhase =
  | "needs_api"
  | "connecting"
  | "awaiting_code"
  | "awaiting_password"
  | "authorized"

export type AppTab = "upload" | "download" | "history" | "settings"

export interface UserSummary {
  id: number
  firstName: string
  username: string | null
  phone: string
}

export interface CredentialsSummary {
  apiId: number
  apiHashMasked: string
  phone: string
  authorized: boolean
  updatedAt: string
}

export interface AppSettings {
  chunkSizeMib: number
  compressionLevel: number
  downloadDir: string
  stagingDir: string
  minimizeToTray: boolean
  targetPeerId: number
  targetPeerTitle: string
  pluginsEnabled: boolean
  disabledPluginIds: string[]
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  chunkSizeMib: 1900,
  compressionLevel: 3,
  downloadDir: "",
  stagingDir: "",
  minimizeToTray: true,
  targetPeerId: 0,
  targetPeerTitle: "Saved Messages",
  pluginsEnabled: false,
  disabledPluginIds: [],
}

export interface TransferChunkRecord {
  id: string
  transferId: string
  chunkIndex: number
  chunkName: string
  chunkSize: number
  sha256: string
  telegramMessageId: number | null
  peerId: number
  status: string
}

export interface TransferRecord {
  id: string
  kind: "upload" | "download" | string
  fileName: string
  sourcePath: string | null
  destPath: string | null
  originalSize: number
  compressedSize: number
  compressionLevel: number
  chunkCount: number
  completedChunks: number
  status: string
  progress: number
  bytesTransferred: number
  speedBps: number
  stageLabel: string
  sha256: string | null
  peerId: number
  peerTitle: string
  error: string | null
  createdAt: string
  updatedAt: string
  chunks: TransferChunkRecord[]
}

export interface DialogSummary {
  peerId: number
  title: string
  kind: string
  username: string | null
}

export interface HfTokenSummary {
  configured: boolean
  skipped: boolean
  tokenMasked: string
  username: string | null
  verified: boolean
  updatedAt: string | null
}

export interface HfCliStatus {
  available: boolean
  executable: string | null
  version: string | null
  supportsModernCache: boolean
  error: string | null
}

export interface HfRepoFile {
  path: string
  size: number
  oid: string | null
}

export interface HfRepoScanResult {
  repoId: string
  repoType: "model" | "dataset" | "space" | string
  revision: string
  isPrivate: boolean
  isGated: boolean
  totalFiles: number
  totalSizeBytes: number
  files: HfRepoFile[]
}

export interface HfStorageEstimate {
  localDir: string
  availableDiskBytes: number
  totalDiskBytes: number
  totalFiles: number
  totalRequiredBytes: number
  largestFileBytes: number
  estimatedSaveStoragePeakBytes: number
  estimatedNormalPeakBytes: number
  saveStorageFits: boolean
  normalFits: boolean
  diskSpaceSavedBytes: number
}

export interface HfQueueItemRecord {
  id: string
  jobId: string
  itemIndex: number
  relativePath: string
  sizeBytes: number
  status: string
  attempts: number
  transferId: string | null
  error: string | null
  updatedAt: string
}

export interface HfJobRecord {
  id: string
  repoId: string
  repoType: string
  revision: string
  downloadScope: "repo" | "files" | string
  storageMode: "save_storage" | "normal" | string
  localDir: string
  jobDir: string
  peerId: number
  peerTitle: string
  totalFiles: number
  completedFiles: number
  failedFiles: number
  totalBytes: number
  downloadedBytes: number
  completedBytes: number
  progress: number
  speedBps: number
  currentFile: string | null
  currentStage: string
  retryCount: number
  status: string
  error: string | null
  createdAt: string
  updatedAt: string
  items: HfQueueItemRecord[]
}

export interface HfCacheSummary {
  stagingDir: string
  stagingBytes: number
  stagingFileCount: number
  systemCacheOutput: string
}

export interface AppProcessInfo {
  pid: number
  os: string
  arch: string
}

export interface BootstrapState {
  authPhase: AuthPhase
  credentials: CredentialsSummary | null
  user: UserSummary | null
  twoFaHint: string | null
  mtprotoConnected: boolean
  wsUrl: string
  settings: AppSettings
  transfers: TransferRecord[]
  cloudFiles: TransferRecord[]
  dialogs: DialogSummary[]
}

export type WsEvent =
  | {
      type: "connected"
      auth_phase: AuthPhase
      mtproto_connected: boolean
      timestamp: string
    }
  | {
      type: "auth_updated"
      auth_phase: AuthPhase
      mtproto_connected: boolean
      user: UserSummary | null
      two_fa_hint: string | null
      message: string | null
    }
  | {
      type: "transfer_updated"
      transfer: TransferRecord
    }
  | {
      type: "transfer_progress"
      transfer_id: string
      kind: string
      status: string
      stage_label: string
      progress: number
      bytes_transferred: number
      total_bytes: number
      compressed_size: number
      speed_bps: number
      chunk_index: number
      chunk_count: number
    }
  | {
      type: "log"
      level: string
      message: string
      timestamp: string
    }
  | {
      type: "hf_job_updated"
      job: HfJobRecord
    }
  | {
      type: "hf_job_progress"
      job_id: string
      status: string
      current_file: string | null
      current_stage: string
      progress: number
      downloaded_bytes: number
      completed_bytes: number
      total_bytes: number
      speed_bps: number
      completed_files: number
    }
  | {
      type: "hf_token_updated"
      summary: HfTokenSummary
    }
