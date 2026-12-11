"use client"

import { useEffect } from "react"
import { AnimatePresence, MotionConfig, motion } from "motion/react"
import {
  HardDrivesIcon,
  SpinnerIcon,
  TelegramLogoIcon,
  WifiHighIcon,
} from "@phosphor-icons/react"

import { AuthScreen } from "@/components/auth-screen"
import { FloatingDock } from "@/components/floating-dock"
import { PluginDialogHost } from "@/components/plugins/plugin-dialog-host"
import { PluginViewHost } from "@/components/plugins/plugin-view-host"
import { Badge } from "@/components/ui/badge"
import { DownloadView } from "@/components/views/download-view"
import { HistoryView } from "@/components/views/history-view"
import { SettingsView } from "@/components/views/settings-view"
import { UploadView } from "@/components/views/upload-view"
import { connectRealtimeWs } from "@/lib/realtime-ws"
import { useAppStore } from "@/stores/app-store"

export function CloudDriveApp() {
  const initialized = useAppStore((s) => s.initialized)
  const loading = useAppStore((s) => s.loading)
  const authPhase = useAppStore((s) => s.authPhase)
  const activeTab = useAppStore((s) => s.activeTab)
  const activeViewPluginId = useAppStore((s) => s.activeViewPluginId)
  const user = useAppStore((s) => s.user)
  const wsUrl = useAppStore((s) => s.wsUrl)
  const wsConnected = useAppStore((s) => s.wsConnected)
  const mtprotoConnected = useAppStore((s) => s.mtprotoConnected)
  const cloudFiles = useAppStore((s) => s.cloudFiles)
  const bootstrap = useAppStore((s) => s.bootstrap)
  const setWsConnected = useAppStore((s) => s.setWsConnected)
  const handleWsEvent = useAppStore((s) => s.handleWsEvent)

  useEffect(() => {
    void bootstrap()
  }, [bootstrap])

  useEffect(() => {
    if (!wsUrl) {
      return
    }
    return connectRealtimeWs(wsUrl, {
      onEvent: handleWsEvent,
      onStatusChange: setWsConnected,
    })
  }, [wsUrl, handleWsEvent, setWsConnected])

  return (
    <MotionConfig reducedMotion="user">
      {!initialized && loading ? (
        <div className="flex min-h-full items-center justify-center p-6">
          <div className="flex items-center gap-3 rounded-2xl border bg-card px-5 py-4 shadow-xs">
            <SpinnerIcon className="size-5 animate-spin text-primary" />
            <span className="text-sm font-medium">
              Initializing SQLite &amp; Telegram MTProto engine...
            </span>
          </div>
        </div>
      ) : authPhase !== "authorized" ? (
        <AuthScreen />
      ) : (
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 pt-4 pb-28 sm:px-6">
          {!activeViewPluginId ? (
            <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card px-4 py-3">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-xl border bg-muted/50">
                  <TelegramLogoIcon
                    className="size-5 text-primary"
                    weight="duotone"
                  />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">
                    {user ? user.firstName : "Telegram Cloud Drive"}
                    {user?.username ? (
                      <span className="ml-1.5 font-normal text-muted-foreground">
                        @{user.username}
                      </span>
                    ) : null}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {cloudFiles.length} archived file
                    {cloudFiles.length === 1 ? "" : "s"} &bull; Zstd 1.9 GB
                    streaming chunks
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={mtprotoConnected ? "secondary" : "outline"}>
                  <HardDrivesIcon />
                  {mtprotoConnected ? "MTProto Ready" : "MTProto Idle"}
                </Badge>
                <Badge variant={wsConnected ? "secondary" : "outline"}>
                  <WifiHighIcon />
                  {wsConnected ? "WS Live" : "WS Offline"}
                </Badge>
              </div>
            </header>
          ) : null}

          <AnimatePresence mode="wait">
            <motion.main
              key={
                activeViewPluginId ? `plugin-${activeViewPluginId}` : activeTab
              }
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16 }}
              className="w-full min-w-0"
            >
              {activeViewPluginId ? (
                <PluginViewHost />
              ) : (
                <>
                  {activeTab === "upload" ? <UploadView /> : null}
                  {activeTab === "download" ? <DownloadView /> : null}
                  {activeTab === "history" ? <HistoryView /> : null}
                  {activeTab === "settings" ? <SettingsView /> : null}
                </>
              )}
            </motion.main>
          </AnimatePresence>

          <FloatingDock />
          <PluginDialogHost />
        </div>
      )}
    </MotionConfig>
  )
}
