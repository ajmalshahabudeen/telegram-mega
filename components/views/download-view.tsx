"use client"

import { useState } from "react"
import { motion } from "motion/react"
import {
  ArrowsClockwiseIcon,
  DownloadSimpleIcon,
  FileArchiveIcon,
  SpinnerIcon,
  StopCircleIcon,
} from "@phosphor-icons/react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Progress } from "@/components/ui/progress"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { formatBytes, formatDateTime, formatSpeed } from "@/lib/format"
import { ensureDirectoryExists, pickSaveDestination } from "@/lib/tauri-api"
import { useAppStore } from "@/stores/app-store"

const ACTIVE_DOWNLOAD_STATUSES = new Set([
  "queued",
  "downloading",
  "decompressing",
])

export function DownloadView() {
  const settings = useAppStore((s) => s.settings)
  const dialogs = useAppStore((s) => s.dialogs)
  const cloudFiles = useAppStore((s) => s.cloudFiles)
  const transfers = useAppStore((s) => s.transfers)
  const syncingCloud = useAppStore((s) => s.syncingCloud)
  const syncFromTelegram = useAppStore((s) => s.syncFromTelegram)
  const downloadCloudFile = useAppStore((s) => s.downloadCloudFile)
  const cancelActiveTransfer = useAppStore((s) => s.cancelActiveTransfer)

  const [selectedPeerDraft, setSelectedPeerDraft] = useState<string | null>(
    null
  )
  const [startingId, setStartingId] = useState<string | null>(null)

  const dialogOptions =
    dialogs.length > 0
      ? dialogs
      : [
          {
            peerId: 0,
            title: "Saved Messages",
            kind: "saved",
            username: null,
          },
        ]

  const defaultPeerId = settings?.targetPeerId ?? 0
  const selectedPeerKey =
    selectedPeerDraft ??
    String(
      dialogOptions.some((d) => d.peerId === defaultPeerId)
        ? defaultPeerId
        : dialogOptions[0].peerId
    )

  const activeDownloads = transfers.filter(
    (t) => t.kind === "download" && ACTIVE_DOWNLOAD_STATUSES.has(t.status)
  )

  const handleSync = async () => {
    try {
      const peerId = Number.parseInt(selectedPeerKey, 10)
      await syncFromTelegram(Number.isFinite(peerId) ? peerId : 0)
      toast.success("Synced uploaded archives from Telegram.")
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to sync from Telegram."
      )
    }
  }

  const handleDownload = async (fileId: string, fileName: string) => {
    setStartingId(fileId)
    try {
      if (settings?.downloadDir) {
        await ensureDirectoryExists(settings.downloadDir)
      }
      const destPath = await pickSaveDestination(
        fileName,
        settings?.downloadDir
      )
      if (!destPath) {
        return
      }
      await downloadCloudFile(fileId, destPath)
      toast.success(`Downloading & decompressing ${fileName}`)
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to start download."
      )
    } finally {
      setStartingId(null)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2 }}
      >
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <DownloadSimpleIcon className="size-4 text-primary" />
                  Cloud Files &amp; Streaming Download
                </CardTitle>
                <CardDescription>
                  Select an archive to download its chunks from Telegram, verify
                  SHA-256 hashes, and stream-decompress straight to your disk.
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  aria-label="Chat to sync manifests from"
                  className="w-48"
                  selectedKey={selectedPeerKey}
                  onSelectionChange={(key) => {
                    if (key !== null) {
                      setSelectedPeerDraft(String(key))
                    }
                  }}
                >
                  <SelectTrigger className="w-full" size="sm">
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
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  isDisabled={syncingCloud}
                  onPress={handleSync}
                >
                  <ArrowsClockwiseIcon
                    className={syncingCloud ? "animate-spin" : ""}
                  />
                  {syncingCloud ? "Syncing..." : "Sync Telegram"}
                </Button>
              </div>
            </div>
          </CardHeader>
        </Card>
      </motion.div>

      {activeDownloads.length > 0 ? (
        <div className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold tracking-tight">
            Active Downloads ({activeDownloads.length})
          </h2>
          {activeDownloads.map((item) => (
            <Card key={item.id} size="sm">
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <CardTitle className="truncate text-sm">
                      {item.fileName}
                    </CardTitle>
                    <CardDescription className="truncate text-xs">
                      {item.stageLabel || item.status}
                    </CardDescription>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Badge variant="outline">
                      {item.status === "decompressing"
                        ? "Decompressing"
                        : `Part ${Math.min(item.completedChunks + 1, Math.max(1, item.chunkCount))}/${Math.max(1, item.chunkCount)}`}
                    </Badge>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Cancel ${item.fileName}`}
                      onPress={() => void cancelActiveTransfer(item.id)}
                    >
                      <StopCircleIcon className="text-destructive" />
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="flex flex-col gap-2">
                <Progress
                  value={Math.max(0, Math.min(100, item.progress))}
                  aria-label={`${item.fileName} download progress`}
                />
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>
                    {formatBytes(item.bytesTransferred)} /{" "}
                    {formatBytes(
                      item.compressedSize > 0
                        ? item.compressedSize
                        : item.originalSize
                    )}
                  </span>
                  <span>
                    {item.progress.toFixed(1)}% &bull;{" "}
                    {formatSpeed(item.speedBps)}
                  </span>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : null}

      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold tracking-tight">
            Stored Telegram Archives ({cloudFiles.length})
          </h2>
        </div>

        {cloudFiles.length === 0 ? (
          <Empty className="border bg-card py-10">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <FileArchiveIcon />
              </EmptyMedia>
              <EmptyTitle>No cloud archives indexed yet</EmptyTitle>
              <EmptyDescription>
                Upload a file from the Upload tab or click &ldquo;Sync
                Telegram&rdquo; to import manifests posted from another device.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="grid gap-3">
            {cloudFiles.map((file) => {
              const savedPercent =
                file.originalSize > 0 && file.compressedSize > 0
                  ? Math.round(
                      (1 - file.compressedSize / file.originalSize) * 100
                    )
                  : 0
              const isBusy = startingId === file.id

              return (
                <Card key={file.id} size="sm">
                  <CardContent className="flex flex-wrap items-center justify-between gap-4 py-1">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border bg-muted/50">
                        <FileArchiveIcon className="size-5 text-primary" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate text-sm font-medium">
                            {file.fileName}
                          </p>
                          <Badge variant="secondary">
                            {file.chunkCount} part
                            {file.chunkCount === 1 ? "" : "s"}
                          </Badge>
                          {savedPercent > 0 ? (
                            <Badge variant="outline">
                              {savedPercent}% smaller
                            </Badge>
                          ) : null}
                        </div>
                        <p className="truncate text-xs text-muted-foreground">
                          Original {formatBytes(file.originalSize)} &bull; Zstd{" "}
                          {formatBytes(file.compressedSize)} &bull;{" "}
                          {file.peerTitle} &bull;{" "}
                          {formatDateTime(file.createdAt)}
                        </p>
                      </div>
                    </div>

                    <Button
                      type="button"
                      size="sm"
                      isDisabled={isBusy}
                      onPress={() =>
                        void handleDownload(file.id, file.fileName)
                      }
                    >
                      {isBusy ? (
                        <>
                          <SpinnerIcon className="animate-spin" />
                          Starting...
                        </>
                      ) : (
                        <>
                          <DownloadSimpleIcon />
                          Download
                        </>
                      )}
                    </Button>
                  </CardContent>
                </Card>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
