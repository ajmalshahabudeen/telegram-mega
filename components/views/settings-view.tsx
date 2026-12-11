"use client"

import { useState } from "react"
import { motion } from "motion/react"
import {
  CheckCircleIcon,
  DatabaseIcon,
  DownloadSimpleIcon,
  FolderOpenIcon,
  GearSixIcon,
  ShieldCheckIcon,
  SignOutIcon,
  SpinnerIcon,
  UploadSimpleIcon,
  UserCircleIcon,
  WarningCircleIcon,
  WifiHighIcon,
} from "@phosphor-icons/react"
import { toast } from "sonner"

import { PluginsSettingsCard } from "@/components/plugins/plugins-settings-card"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { resolveDialogOptions } from "@/lib/dialogs"
import { formatBytes } from "@/lib/format"
import { checkTelegramPortalStatus, type EndpointCheckResult } from "@/lib/http"
import {
  ensureDirectoryExists,
  pickBackupDestination,
  pickDirectory,
  pickRestoreDatabaseFile,
} from "@/lib/tauri-api"
import { DEFAULT_APP_SETTINGS, type AppSettings } from "@/lib/types"
import { useAppStore } from "@/stores/app-store"

const COMPRESSION_LEVELS = [
  { id: "1", label: "Level 1 — Fastest streaming" },
  { id: "3", label: "Level 3 — Balanced default" },
  { id: "6", label: "Level 6 — Smaller archives" },
  { id: "9", label: "Level 9 — High compression" },
]

export function SettingsView() {
  const user = useAppStore((s) => s.user)
  const credentials = useAppStore((s) => s.credentials)
  const settings = useAppStore((s) => s.settings)
  const dialogs = useAppStore((s) => s.dialogs)
  const wsUrl = useAppStore((s) => s.wsUrl)
  const wsConnected = useAppStore((s) => s.wsConnected)
  const mtprotoConnected = useAppStore((s) => s.mtprotoConnected)
  const logs = useAppStore((s) => s.logs)
  const saveSettings = useAppStore((s) => s.saveSettings)
  const backupDbToFile = useAppStore((s) => s.backupDbToFile)
  const restoreDbFromFile = useAppStore((s) => s.restoreDbFromFile)
  const logout = useAppStore((s) => s.logout)

  const [draft, setDraft] = useState<Partial<AppSettings>>({})
  const [saving, setSaving] = useState(false)
  const [backingUp, setBackingUp] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const [checkingNet, setCheckingNet] = useState(false)
  const [netResult, setNetResult] = useState<EndpointCheckResult | null>(null)

  const baseSettings: AppSettings = settings ?? DEFAULT_APP_SETTINGS
  const effectiveSettings: AppSettings = {
    ...baseSettings,
    ...draft,
  }

  const dialogOptions = resolveDialogOptions(dialogs, effectiveSettings)

  const updateDraft = (patch: Partial<AppSettings>) => {
    setDraft((prev) => ({
      ...prev,
      ...patch,
    }))
  }

  const handleBrowseDir = async (
    field: "downloadDir" | "stagingDir",
    title: string
  ) => {
    try {
      const selected = await pickDirectory(title)
      if (selected) {
        await ensureDirectoryExists(selected)
        updateDraft({ [field]: selected })
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to select directory."
      )
    }
  }

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      const normalizedChunk = Math.max(
        100,
        Math.min(1900, Number(effectiveSettings.chunkSizeMib) || 1900)
      )
      await saveSettings({
        ...effectiveSettings,
        chunkSizeMib: normalizedChunk,
      })
      setDraft({})
      toast.success("Settings saved to SQLite.")
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to update settings."
      )
    } finally {
      setSaving(false)
    }
  }

  const handleLogout = async (clearCredentials: boolean) => {
    setLoggingOut(true)
    try {
      await logout(clearCredentials)
      toast.success(
        clearCredentials
          ? "Logged out and cleared SQLite API credentials."
          : "Logged out of Telegram session."
      )
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Logout failed.")
    } finally {
      setLoggingOut(false)
    }
  }

  const handleNetworkCheck = async () => {
    setCheckingNet(true)
    try {
      const result = await checkTelegramPortalStatus()
      setNetResult(result)
      if (result.ok) {
        toast.success(`Telegram reachable in ${result.latencyMs} ms`)
      } else {
        toast.error(result.error || "Telegram check returned an error")
      }
    } finally {
      setCheckingNet(false)
    }
  }

  const handleBackupDatabase = async () => {
    setBackingUp(true)
    try {
      const destPath = await pickBackupDestination(
        effectiveSettings.downloadDir
      )
      if (!destPath) {
        return
      }
      const bytes = await backupDbToFile(destPath)
      toast.success(
        `SQLite backup saved (${formatBytes(bytes)}) to ${destPath}`
      )
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to back up database."
      )
    } finally {
      setBackingUp(false)
    }
  }

  const handleRestoreDatabase = async () => {
    setRestoring(true)
    try {
      const sourcePath = await pickRestoreDatabaseFile()
      if (!sourcePath) {
        return
      }
      const restored = await restoreDbFromFile(sourcePath)
      setDraft({})
      toast.success(
        restored.authPhase === "authorized"
          ? "Database restored and Telegram session reconnected."
          : "Database restored from backup."
      )
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to restore database."
      )
    } finally {
      setRestoring(false)
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="flex flex-col gap-6"
    >
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2">
                <UserCircleIcon className="size-4 text-primary" />
                Telegram Account &amp; SQLite Session
              </CardTitle>
              <CardDescription>
                Credentials and MTProto peer/DC state are stored inside
                telegram_mega.db.
              </CardDescription>
            </div>
            <Badge variant={mtprotoConnected ? "secondary" : "outline"}>
              {mtprotoConnected ? "MTProto Connected" : "Disconnected"}
            </Badge>
          </div>
        </CardHeader>

        <CardContent className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border bg-muted/30 px-3 py-2">
            <p className="text-xs text-muted-foreground">Account</p>
            <p className="truncate text-sm font-medium">
              {user ? user.firstName : "Not signed in"}
              {user?.username ? ` (@${user.username})` : ""}
            </p>
          </div>
          <div className="rounded-xl border bg-muted/30 px-3 py-2">
            <p className="text-xs text-muted-foreground">Phone</p>
            <p className="truncate text-sm font-medium">
              {user?.phone || credentials?.phone || "—"}
            </p>
          </div>
          <div className="rounded-xl border bg-muted/30 px-3 py-2">
            <p className="text-xs text-muted-foreground">API ID / Hash</p>
            <p className="truncate text-sm font-medium">
              {credentials
                ? `${credentials.apiId} (${credentials.apiHashMasked})`
                : "Not saved"}
            </p>
          </div>
        </CardContent>

        <CardFooter className="flex-wrap justify-end gap-2 border-t">
          <Button
            type="button"
            variant="outline"
            size="sm"
            isDisabled={loggingOut}
            onPress={() => void handleLogout(false)}
          >
            <SignOutIcon />
            Sign Out Session
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            isDisabled={loggingOut}
            onPress={() => void handleLogout(true)}
          >
            <SignOutIcon />
            Clear Saved API &amp; Sign Out
          </Button>
        </CardFooter>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <GearSixIcon className="size-4 text-primary" />
            Compression, Chunking &amp; Tray Reliability
          </CardTitle>
          <CardDescription>
            Configure Rust disk streaming chunk size (max 1900 MiB = ~1.9 GB),
            Zstd compression level, directories, and single-instance tray mode.
          </CardDescription>
        </CardHeader>

        <form onSubmit={handleSaveSettings}>
          <CardContent className="flex flex-col gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <Label htmlFor="settings-chunk-size">
                  Chunk Split Size (MiB, 100–1900)
                </Label>
                <Input
                  id="settings-chunk-size"
                  type="number"
                  min={100}
                  max={1900}
                  value={effectiveSettings.chunkSizeMib}
                  onChange={(e) =>
                    updateDraft({
                      chunkSizeMib: Number.parseInt(e.target.value, 10) || 1900,
                    })
                  }
                />
              </div>

              <div className="flex flex-col gap-2">
                <Label>Zstd Compression Level</Label>
                <Select
                  aria-label="Zstd compression level"
                  className="w-full"
                  selectedKey={String(effectiveSettings.compressionLevel)}
                  onSelectionChange={(key) => {
                    if (key !== null) {
                      updateDraft({
                        compressionLevel: Number.parseInt(String(key), 10) || 3,
                      })
                    }
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {COMPRESSION_LEVELS.map((level) => (
                      <SelectItem
                        key={level.id}
                        id={level.id}
                        textValue={level.label}
                      >
                        {level.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <Label>Default Destination Chat</Label>
              <Select
                aria-label="Default destination chat"
                className="w-full"
                selectedKey={String(effectiveSettings.targetPeerId)}
                onSelectionChange={(key) => {
                  if (key !== null) {
                    const peerId = Number.parseInt(String(key), 10)
                    if (Number.isFinite(peerId)) {
                      const matched = dialogOptions.find(
                        (d) => d.peerId === peerId
                      )
                      updateDraft({
                        targetPeerId: peerId,
                        targetPeerTitle:
                          matched?.title ??
                          (peerId === 0 ? "Saved Messages" : `Chat ${peerId}`),
                      })
                    }
                  }
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {dialogOptions.map((dialog) => (
                    <SelectItem
                      key={dialog.peerId}
                      id={String(dialog.peerId)}
                      textValue={dialog.title}
                    >
                      <span className="truncate">{dialog.title}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="settings-download-dir">
                Default Download Directory
              </Label>
              <div className="flex gap-2">
                <Input
                  id="settings-download-dir"
                  value={effectiveSettings.downloadDir}
                  onChange={(e) => updateDraft({ downloadDir: e.target.value })}
                  placeholder="Select default downloads directory"
                />
                <Button
                  type="button"
                  variant="outline"
                  onPress={() =>
                    void handleBrowseDir(
                      "downloadDir",
                      "Select default download folder"
                    )
                  }
                >
                  <FolderOpenIcon />
                  Browse
                </Button>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="settings-staging-dir">
                Disk Staging / Chunk Cache Directory
              </Label>
              <div className="flex gap-2">
                <Input
                  id="settings-staging-dir"
                  value={effectiveSettings.stagingDir}
                  onChange={(e) => updateDraft({ stagingDir: e.target.value })}
                  placeholder="Select temporary disk staging folder"
                />
                <Button
                  type="button"
                  variant="outline"
                  onPress={() =>
                    void handleBrowseDir(
                      "stagingDir",
                      "Select staging chunk folder"
                    )
                  }
                >
                  <FolderOpenIcon />
                  Browse
                </Button>
              </div>
            </div>

            <div className="flex items-center justify-between rounded-2xl border bg-muted/30 px-4 py-3">
              <div className="pr-4">
                <p className="text-sm font-medium">
                  Keep running in System Tray on window close
                </p>
                <p className="text-xs text-muted-foreground">
                  Pairs with single-instance lock so background transfers finish
                  safely even when the window is hidden.
                </p>
              </div>
              <Switch
                aria-label="Minimize to system tray when closing window"
                isSelected={effectiveSettings.minimizeToTray}
                onChange={(selected) =>
                  updateDraft({ minimizeToTray: selected })
                }
              />
            </div>
          </CardContent>

          <CardFooter className="mt-2 justify-between gap-2 border-t">
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <ShieldCheckIcon className="size-4 text-primary" />
              All chunks use disk-backed streaming I/O
            </span>
            <Button type="submit" isDisabled={saving}>
              {saving ? (
                <>
                  <SpinnerIcon className="animate-spin" />
                  Saving...
                </>
              ) : (
                "Save Settings"
              )}
            </Button>
          </CardFooter>
        </form>
      </Card>

      <PluginsSettingsCard />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <DatabaseIcon className="size-4 text-primary" />
            Database Backup &amp; Restore
          </CardTitle>
          <CardDescription>
            Export or restore a standalone{" "}
            <code className="rounded bg-muted px-1 py-0.5 text-xs text-foreground">
              .db
            </code>{" "}
            snapshot containing your Telegram API credentials, MTProto session,
            settings, and transfer history using SQLite&apos;s atomic Online
            Backup API (safe across WAL mode without torn reads).
          </CardDescription>
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          <Alert variant="destructive">
            <WarningCircleIcon />
            <AlertTitle>Restore replaces current local data</AlertTitle>
            <AlertDescription>
              Restoring from a backup file overwrites your active SQLite
              database directly. Any current credentials, session keys,
              settings, or transfer records added since that backup was created
              will be permanently lost. Create a backup first if you want to
              keep your current state.
            </AlertDescription>
          </Alert>
        </CardContent>

        <CardFooter className="flex-wrap justify-end gap-2 border-t">
          <Button
            type="button"
            variant="outline"
            size="sm"
            isDisabled={backingUp || restoring}
            onPress={() => void handleBackupDatabase()}
          >
            {backingUp ? (
              <>
                <SpinnerIcon className="animate-spin" />
                Backing up...
              </>
            ) : (
              <>
                <DownloadSimpleIcon />
                Backup Database (.db)
              </>
            )}
          </Button>

          <AlertDialogTrigger>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              isDisabled={backingUp || restoring}
            >
              {restoring ? (
                <>
                  <SpinnerIcon className="animate-spin" />
                  Restoring...
                </>
              ) : (
                <>
                  <UploadSimpleIcon />
                  Restore from Backup (.db)
                </>
              )}
            </Button>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  Overwrite current SQLite database?
                </AlertDialogTitle>
                <AlertDialogDescription>
                  All current local API credentials, MTProto session data,
                  settings, and transfer history will be permanently lost and
                  replaced with the selected backup file. Active transfers must
                  be stopped first.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  variant="destructive"
                  onPress={() => void handleRestoreDatabase()}
                >
                  Choose Backup &amp; Overwrite
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialogTrigger>
        </CardFooter>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2">
                <WifiHighIcon className="size-4 text-primary" />
                Realtime WebSocket &amp; Network Diagnostics
              </CardTitle>
              <CardDescription>
                {wsUrl
                  ? `Connected endpoint: ${wsUrl}`
                  : "WebSocket stream initializes in Tauri desktop runtime."}
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant={wsConnected ? "secondary" : "destructive"}>
                {wsConnected ? "WS Connected" : "WS Disconnected"}
              </Badge>
              <Button
                type="button"
                variant="outline"
                size="sm"
                isDisabled={checkingNet}
                onPress={handleNetworkCheck}
              >
                {checkingNet ? (
                  <SpinnerIcon className="animate-spin" />
                ) : (
                  <WifiHighIcon />
                )}
                Check Telegram HTTP
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-3">
          {netResult ? (
            <div className="flex items-center justify-between rounded-xl border bg-muted/40 px-3 py-2 text-xs">
              <span className="flex items-center gap-1.5">
                {netResult.ok ? (
                  <CheckCircleIcon className="size-4 text-primary" />
                ) : (
                  <WarningCircleIcon className="size-4 text-destructive" />
                )}
                {netResult.url} ({netResult.transport})
              </span>
              <span className="text-muted-foreground">
                {netResult.status !== null ? `HTTP ${netResult.status}` : "Err"}{" "}
                &bull; {netResult.latencyMs} ms
              </span>
            </div>
          ) : null}

          <div className="flex flex-col gap-1.5 rounded-2xl border bg-muted/30 p-3">
            <p className="text-xs font-medium text-muted-foreground">
              Recent Realtime Events ({logs.length})
            </p>
            {logs.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No backend events received in this session yet.
              </p>
            ) : (
              <div className="flex max-h-44 flex-col gap-1 overflow-y-auto pr-1 text-xs">
                {logs.slice(0, 20).map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-start justify-between gap-2 rounded-lg border border-border/60 bg-background px-2.5 py-1.5"
                  >
                    <span className="min-w-0 flex-1 break-words">
                      <Badge variant="outline" className="mr-1.5 uppercase">
                        {entry.level}
                      </Badge>
                      {entry.message}
                    </span>
                    <span className="shrink-0 text-[11px] text-muted-foreground">
                      {entry.timestamp.slice(11, 19)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </motion.div>
  )
}
