import { create } from "zustand"

import {
  backupDatabase,
  cancelTransfer,
  deleteTransferRecord,
  fetchBootstrapState,
  getDialogs,
  getHistory,
  logoutTelegram,
  restoreDatabase,
  saveApiAndRequestCode,
  startDownload,
  startUpload,
  submit2faPassword,
  submitLoginCode,
  syncCloudFiles,
  updateSettings,
} from "@/lib/tauri-api"
import type {
  AppSettings,
  AppTab,
  AuthPhase,
  BootstrapState,
  CredentialsSummary,
  DialogSummary,
  TransferRecord,
  UserSummary,
  WsEvent,
} from "@/lib/types"

export interface LogEntry {
  id: string
  level: string
  message: string
  timestamp: string
}

interface AppStoreState {
  initialized: boolean
  loading: boolean
  activeTab: AppTab
  authPhase: AuthPhase
  authBusy: boolean
  authError: string | null
  credentials: CredentialsSummary | null
  user: UserSummary | null
  twoFaHint: string | null
  mtprotoConnected: boolean
  wsUrl: string
  wsConnected: boolean
  settings: AppSettings | null
  transfers: TransferRecord[]
  cloudFiles: TransferRecord[]
  dialogs: DialogSummary[]
  syncingCloud: boolean
  logs: LogEntry[]

  setActiveTab: (tab: AppTab) => void
  setWsConnected: (connected: boolean) => void
  clearAuthError: () => void
  bootstrap: () => Promise<void>
  requestCode: (apiId: number, apiHash: string, phone: string) => Promise<void>
  verifyCode: (code: string) => Promise<void>
  verifyPassword: (password: string) => Promise<void>
  logout: (clearCredentials: boolean) => Promise<void>
  refreshDialogs: () => Promise<void>
  uploadFile: (
    sourcePath: string,
    targetPeerId?: number,
    targetPeerTitle?: string
  ) => Promise<TransferRecord>
  downloadCloudFile: (
    sourceTransferId: string,
    destPath: string
  ) => Promise<TransferRecord>
  cancelActiveTransfer: (transferId: string) => Promise<void>
  syncFromTelegram: (
    targetPeerId?: number,
    targetPeerTitle?: string
  ) => Promise<void>
  refreshHistory: () => Promise<void>
  removeTransfer: (transferId: string) => Promise<void>
  saveSettings: (next: AppSettings) => Promise<void>
  setDefaultDestination: (peerId: number, title: string) => Promise<void>
  backupDbToFile: (destPath: string) => Promise<number>
  restoreDbFromFile: (sourcePath: string) => Promise<BootstrapState>
  handleWsEvent: (event: WsEvent) => void
}

function upsertTransferInList(
  list: TransferRecord[],
  incoming: TransferRecord
): TransferRecord[] {
  const index = list.findIndex((item) => item.id === incoming.id)
  if (index === -1) {
    return [incoming, ...list]
  }
  const next = [...list]
  next[index] = incoming
  return next
}

export const useAppStore = create<AppStoreState>((set, get) => ({
  initialized: false,
  loading: false,
  activeTab: "upload",
  authPhase: "needs_api",
  authBusy: false,
  authError: null,
  credentials: null,
  user: null,
  twoFaHint: null,
  mtprotoConnected: false,
  wsUrl: "",
  wsConnected: false,
  settings: null,
  transfers: [],
  cloudFiles: [],
  dialogs: [],
  syncingCloud: false,
  logs: [],

  setActiveTab: (activeTab) => set({ activeTab }),
  setWsConnected: (wsConnected) => set({ wsConnected }),
  clearAuthError: () => set({ authError: null }),

  bootstrap: async () => {
    set({ loading: true })
    try {
      const data = await fetchBootstrapState()
      set({
        initialized: true,
        loading: false,
        authPhase: data.authPhase,
        credentials: data.credentials,
        user: data.user,
        twoFaHint: data.twoFaHint,
        mtprotoConnected: data.mtprotoConnected,
        wsUrl: data.wsUrl,
        settings: data.settings,
        transfers: data.transfers,
        cloudFiles: data.cloudFiles,
        dialogs: data.dialogs,
      })
    } catch (err) {
      set({
        initialized: true,
        loading: false,
        authError: err instanceof Error ? err.message : String(err),
      })
    }
  },

  requestCode: async (apiId, apiHash, phone) => {
    set({ authBusy: true, authError: null })
    try {
      const nextPhase = await saveApiAndRequestCode({ apiId, apiHash, phone })
      set({ authPhase: nextPhase, authBusy: false })
    } catch (err) {
      set({
        authPhase: "needs_api",
        authBusy: false,
        authError: err instanceof Error ? err.message : String(err),
      })
      throw err
    }
  },

  verifyCode: async (code) => {
    set({ authBusy: true, authError: null })
    try {
      const nextPhase = await submitLoginCode(code)
      set({ authPhase: nextPhase, authBusy: false })
      if (nextPhase === "authorized") {
        await get().bootstrap()
      }
    } catch (err) {
      set({
        authBusy: false,
        authError: err instanceof Error ? err.message : String(err),
      })
      throw err
    }
  },

  verifyPassword: async (password) => {
    set({ authBusy: true, authError: null })
    try {
      const nextPhase = await submit2faPassword(password)
      set({ authPhase: nextPhase, authBusy: false })
      if (nextPhase === "authorized") {
        await get().bootstrap()
      }
    } catch (err) {
      set({
        authBusy: false,
        authError: err instanceof Error ? err.message : String(err),
      })
      throw err
    }
  },

  logout: async (clearCredentials) => {
    set({ authBusy: true, authError: null })
    try {
      await logoutTelegram(clearCredentials)
      await get().bootstrap()
      set({ authBusy: false })
    } catch (err) {
      set({
        authBusy: false,
        authError: err instanceof Error ? err.message : String(err),
      })
      throw err
    }
  },

  refreshDialogs: async () => {
    const dialogs = await getDialogs()
    set({ dialogs })
  },

  uploadFile: async (sourcePath, targetPeerId, targetPeerTitle) => {
    const record = await startUpload(sourcePath, targetPeerId, targetPeerTitle)
    set((state) => ({
      transfers: upsertTransferInList(state.transfers, record),
    }))
    return record
  },

  downloadCloudFile: async (sourceTransferId, destPath) => {
    const record = await startDownload(sourceTransferId, destPath)
    set((state) => ({
      transfers: upsertTransferInList(state.transfers, record),
    }))
    return record
  },

  cancelActiveTransfer: async (transferId) => {
    await cancelTransfer(transferId)
  },

  syncFromTelegram: async (targetPeerId, targetPeerTitle) => {
    set({ syncingCloud: true })
    try {
      const synced = await syncCloudFiles(targetPeerId, targetPeerTitle)
      const history = await getHistory()
      set({
        cloudFiles: synced,
        transfers: history,
        syncingCloud: false,
      })
    } catch (err) {
      set({ syncingCloud: false })
      throw err
    }
  },

  refreshHistory: async () => {
    const transfers = await getHistory()
    const cloudFiles = transfers.filter(
      (t) => t.kind === "upload" && t.status === "completed"
    )
    set({ transfers, cloudFiles })
  },

  removeTransfer: async (transferId) => {
    await deleteTransferRecord(transferId)
    set((state) => ({
      transfers: state.transfers.filter((t) => t.id !== transferId),
      cloudFiles: state.cloudFiles.filter((t) => t.id !== transferId),
    }))
  },

  saveSettings: async (next) => {
    const saved = await updateSettings(next)
    set({ settings: saved })
  },

  setDefaultDestination: async (peerId, title) => {
    const current = get().settings ?? {
      chunkSizeMib: 1900,
      compressionLevel: 3,
      downloadDir: "",
      stagingDir: "",
      minimizeToTray: true,
      targetPeerId: 0,
      targetPeerTitle: "Saved Messages",
    }
    const nextSettings: AppSettings = {
      ...current,
      targetPeerId: peerId,
      targetPeerTitle: title,
    }
    set({ settings: nextSettings })
    try {
      const saved = await updateSettings(nextSettings)
      set({ settings: saved })
    } catch (err) {
      set({ settings: current })
      throw err
    }
  },

  backupDbToFile: async (destPath) => {
    return backupDatabase(destPath)
  },

  restoreDbFromFile: async (sourcePath) => {
    const data = await restoreDatabase(sourcePath)
    set({
      initialized: true,
      loading: false,
      authError: null,
      authPhase: data.authPhase,
      credentials: data.credentials,
      user: data.user,
      twoFaHint: data.twoFaHint,
      mtprotoConnected: data.mtprotoConnected,
      wsUrl: data.wsUrl,
      settings: data.settings,
      transfers: data.transfers,
      cloudFiles: data.cloudFiles,
      dialogs: data.dialogs,
    })
    return data
  },

  handleWsEvent: (event) => {
    if (event.type === "auth_updated") {
      set((state) => ({
        authPhase: event.auth_phase,
        mtprotoConnected: event.mtproto_connected,
        user: event.user ?? state.user,
        twoFaHint: event.two_fa_hint,
        authError: event.message ?? state.authError,
      }))
      if (event.auth_phase === "authorized" && get().dialogs.length === 0) {
        void get().bootstrap()
      }
      return
    }

    if (event.type === "transfer_updated") {
      set((state) => {
        const transfers = upsertTransferInList(state.transfers, event.transfer)
        const cloudFiles =
          event.transfer.kind === "upload" &&
          event.transfer.status === "completed"
            ? upsertTransferInList(state.cloudFiles, event.transfer)
            : state.cloudFiles
        return { transfers, cloudFiles }
      })
      return
    }

    if (event.type === "transfer_progress") {
      set((state) => ({
        transfers: state.transfers.map((item) =>
          item.id === event.transfer_id
            ? {
                ...item,
                status: event.status,
                stageLabel: event.stage_label,
                progress: event.progress,
                bytesTransferred: event.bytes_transferred,
                compressedSize:
                  event.compressed_size > 0
                    ? event.compressed_size
                    : item.compressedSize,
                speedBps: event.speed_bps,
                completedChunks:
                  event.status === "uploading" || event.status === "downloading"
                    ? event.chunk_index
                    : item.completedChunks,
                chunkCount:
                  event.chunk_count > 0 ? event.chunk_count : item.chunkCount,
              }
            : item
        ),
      }))
      return
    }

    if (event.type === "log") {
      set((state) => ({
        logs: [
          {
            id: `${event.timestamp}-${Math.random().toString(36).slice(2, 7)}`,
            level: event.level,
            message: event.message,
            timestamp: event.timestamp,
          },
          ...state.logs,
        ].slice(0, 60),
      }))
    }
  },
}))
