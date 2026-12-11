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
import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
  type AppTab,
  type AuthPhase,
  type BootstrapState,
  type CredentialsSummary,
  type DialogSummary,
  type HfJobRecord,
  type HfTokenSummary,
  type TransferRecord,
  type UserSummary,
  type WsEvent,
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
  activePluginId: string | null
  activeViewPluginId: string | null
  hfToken: HfTokenSummary | null
  hfJobs: HfJobRecord[]

  setActiveTab: (tab: AppTab) => void
  setActivePluginId: (pluginId: string | null) => void
  setActiveViewPluginId: (pluginId: string | null) => void
  setHfToken: (summary: HfTokenSummary | null) => void
  setHfJobs: (jobs: HfJobRecord[]) => void
  upsertHfJob: (job: HfJobRecord) => void
  removeHfJob: (jobId: string) => void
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
  setPluginsEnabled: (enabled: boolean) => Promise<void>
  togglePluginEnabled: (pluginId: string, enabled: boolean) => Promise<void>
  backupDbToFile: (destPath: string) => Promise<number>
  restoreDbFromFile: (sourcePath: string) => Promise<BootstrapState>
  handleWsEvent: (event: WsEvent) => void
}

function upsertRecordById<T extends { id: string }>(
  list: T[],
  incoming: T
): T[] {
  const index = list.findIndex((item) => item.id === incoming.id)
  if (index === -1) {
    return [incoming, ...list]
  }
  const next = [...list]
  next[index] = incoming
  return next
}

async function patchAndPersistSettings(
  get: () => AppStoreState,
  set: (partial: Partial<AppStoreState>) => void,
  buildPatch: (current: AppSettings) => Partial<AppSettings>,
  extraState?: (
    next: AppSettings,
    currentActivePluginId: string | null,
    currentActiveViewPluginId: string | null
  ) => Partial<AppStoreState>
): Promise<void> {
  const previous = get().settings
  const previousActivePluginId = get().activePluginId
  const previousActiveViewPluginId = get().activeViewPluginId
  const base: AppSettings = previous ?? DEFAULT_APP_SETTINGS
  const nextSettings: AppSettings = {
    ...base,
    ...buildPatch(base),
  }
  const nextExtra = extraState
    ? extraState(
        nextSettings,
        previousActivePluginId,
        previousActiveViewPluginId
      )
    : {}
  set({ settings: nextSettings, ...nextExtra })
  try {
    const saved = await updateSettings(nextSettings)
    set({ settings: saved })
  } catch (err) {
    set({
      settings: previous,
      activePluginId: previousActivePluginId,
      activeViewPluginId: previousActiveViewPluginId,
    })
    throw err
  }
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
  activePluginId: null,
  activeViewPluginId: null,
  hfToken: null,
  hfJobs: [],

  setActiveTab: (activeTab) => set({ activeTab, activeViewPluginId: null }),
  setActivePluginId: (activePluginId) => set({ activePluginId }),
  setActiveViewPluginId: (activeViewPluginId) => set({ activeViewPluginId }),
  setHfToken: (hfToken) => set({ hfToken }),
  setHfJobs: (hfJobs) => set({ hfJobs }),
  upsertHfJob: (job) =>
    set((state) => ({ hfJobs: upsertRecordById(state.hfJobs, job) })),
  removeHfJob: (jobId) =>
    set((state) => ({
      hfJobs: state.hfJobs.filter((j) => j.id !== jobId),
    })),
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
      set({ activePluginId: null, activeViewPluginId: null })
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
      transfers: upsertRecordById(state.transfers, record),
    }))
    return record
  },

  downloadCloudFile: async (sourceTransferId, destPath) => {
    const record = await startDownload(sourceTransferId, destPath)
    set((state) => ({
      transfers: upsertRecordById(state.transfers, record),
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
    set((state) => ({
      settings: saved,
      activePluginId:
        saved.pluginsEnabled &&
        state.activePluginId &&
        !saved.disabledPluginIds.includes(state.activePluginId)
          ? state.activePluginId
          : null,
      activeViewPluginId:
        saved.pluginsEnabled &&
        state.activeViewPluginId &&
        !saved.disabledPluginIds.includes(state.activeViewPluginId)
          ? state.activeViewPluginId
          : null,
    }))
  },

  setDefaultDestination: async (peerId, title) =>
    patchAndPersistSettings(get, set, () => ({
      targetPeerId: peerId,
      targetPeerTitle: title,
    })),

  setPluginsEnabled: async (enabled) =>
    patchAndPersistSettings(
      get,
      set,
      () => ({ pluginsEnabled: enabled }),
      (next, activePluginId, activeViewPluginId) => ({
        activePluginId: next.pluginsEnabled ? activePluginId : null,
        activeViewPluginId: next.pluginsEnabled ? activeViewPluginId : null,
      })
    ),

  togglePluginEnabled: async (pluginId, enabled) =>
    patchAndPersistSettings(
      get,
      set,
      (current) => {
        const nextDisabled = enabled
          ? current.disabledPluginIds.filter((id) => id !== pluginId)
          : current.disabledPluginIds.includes(pluginId)
            ? current.disabledPluginIds
            : [...current.disabledPluginIds, pluginId]
        return { disabledPluginIds: nextDisabled }
      },
      (next, activePluginId, activeViewPluginId) => ({
        activePluginId:
          activePluginId && next.disabledPluginIds.includes(activePluginId)
            ? null
            : activePluginId,
        activeViewPluginId:
          activeViewPluginId &&
          next.disabledPluginIds.includes(activeViewPluginId)
            ? null
            : activeViewPluginId,
      })
    ),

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
      activePluginId: null,
      activeViewPluginId: null,
      hfToken: null,
      hfJobs: [],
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
        const transfers = upsertRecordById(state.transfers, event.transfer)
        const cloudFiles =
          event.transfer.kind === "upload" &&
          event.transfer.status === "completed"
            ? upsertRecordById(state.cloudFiles, event.transfer)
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
      return
    }

    if (event.type === "hf_job_updated") {
      set((state) => ({
        hfJobs: upsertRecordById(state.hfJobs, event.job),
      }))
      return
    }

    if (event.type === "hf_job_progress") {
      set((state) => ({
        hfJobs: state.hfJobs.map((job) =>
          job.id === event.job_id
            ? {
                ...job,
                status: event.status,
                currentFile: event.current_file,
                currentStage: event.current_stage,
                progress: event.progress,
                downloadedBytes: event.downloaded_bytes,
                completedBytes: event.completed_bytes,
                totalBytes:
                  event.total_bytes > 0 ? event.total_bytes : job.totalBytes,
                speedBps: event.speed_bps,
                completedFiles: event.completed_files,
              }
            : job
        ),
      }))
      return
    }

    if (event.type === "hf_token_updated") {
      set({ hfToken: event.summary })
    }
  },
}))
