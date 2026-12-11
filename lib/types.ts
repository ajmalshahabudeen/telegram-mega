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
