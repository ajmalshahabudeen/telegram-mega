"use client"

import { useState } from "react"
import { motion } from "motion/react"
import {
  ArrowsClockwiseIcon,
  FileArchiveIcon,
  FolderOpenIcon,
  HardDrivesIcon,
  SpinnerIcon,
  StopCircleIcon,
  UploadSimpleIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react"
import { toast } from "sonner"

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
import { resolveDialogOptions } from "@/lib/dialogs"
import { estimateChunkCount, formatBytes, formatSpeed } from "@/lib/format"
import { pickUploadFile, type PickedFileMeta } from "@/lib/tauri-api"
import { useAppStore } from "@/stores/app-store"

const ACTIVE_UPLOAD_STATUSES = new Set(["queued", "compressing", "uploading"])

export function UploadView() {
  const settings = useAppStore((s) => s.settings)
  const dialogs = useAppStore((s) => s.dialogs)
  const transfers = useAppStore((s) => s.transfers)
  const mtprotoConnected = useAppStore((s) => s.mtprotoConnected)
  const uploadFile = useAppStore((s) => s.uploadFile)
  const setDefaultDestination = useAppStore((s) => s.setDefaultDestination)
  const cancelActiveTransfer = useAppStore((s) => s.cancelActiveTransfer)
  const refreshDialogs = useAppStore((s) => s.refreshDialogs)

  const [pickedFile, setPickedFile] = useState<PickedFileMeta | null>(null)
  const [startingUpload, setStartingUpload] = useState(false)
  const [refreshingChats, setRefreshingChats] = useState(false)

  const dialogOptions = resolveDialogOptions(dialogs, settings)

  const defaultPeerId = settings?.targetPeerId ?? 0
  const selectedDialog =
    dialogOptions.find((d) => d.peerId === defaultPeerId) ?? dialogOptions[0]
  const selectedPeerKey = String(selectedDialog.peerId)

  const activeUploads = transfers.filter(
    (t) => t.kind === "upload" && ACTIVE_UPLOAD_STATUSES.has(t.status)
  )

  const chunkSizeMib = settings?.chunkSizeMib ?? 1900
  const compressionLevel = settings?.compressionLevel ?? 3

  const handlePickFile = async () => {
    try {
      const meta = await pickUploadFile()
      if (meta) {
        setPickedFile(meta)
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to inspect selected file."
      )
    }
  }

  const handleRefreshDialogs = async () => {
    setRefreshingChats(true)
    try {
      await refreshDialogs()
      toast.success("Telegram chats refreshed.")
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to load Telegram chats."
      )
    } finally {
      setRefreshingChats(false)
    }
  }

  const handleSelectDestination = async (key: string) => {
    const peerId = Number.parseInt(key, 10)
    if (!Number.isFinite(peerId)) {
      return
    }
    const dialog = dialogOptions.find((d) => d.peerId === peerId)
    const title =
      dialog?.title ?? (peerId === 0 ? "Saved Messages" : `Chat ${peerId}`)
    try {
      await setDefaultDestination(peerId, title)
      toast.success(`Default destination set to ${title}`)
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : "Failed to save default destination chat."
      )
    }
  }

  const handleStartUpload = async () => {
    if (!pickedFile) {
      toast.error("Choose a file first.")
      return
    }
    setStartingUpload(true)
    try {
      await uploadFile(
        pickedFile.path,
        selectedDialog.peerId,
        selectedDialog.title
      )
      toast.success(
        `Started streaming upload for ${pickedFile.name} to ${selectedDialog.title}`
      )
      setPickedFile(null)
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to start upload."
      )
    } finally {
      setStartingUpload(false)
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
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <UploadSimpleIcon className="size-4 text-primary" />
                  Stream Compress &amp; Upload
                </CardTitle>
                <CardDescription>
                  Files are Zstd-compressed and split into &le;{" "}
                  {(chunkSizeMib / 1024).toFixed(2)} GB ({chunkSizeMib} MiB)
                  disk chunks inside Rust using fixed 1 MiB buffers, then
                  uploaded directly over MTProto.
                </CardDescription>
              </div>
              <Badge variant={mtprotoConnected ? "secondary" : "outline"}>
                Zstd level {compressionLevel}
              </Badge>
            </div>
          </CardHeader>

          <CardContent className="flex flex-col gap-5">
            <div className="flex flex-col gap-4 rounded-2xl border border-dashed border-border bg-muted/30 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border bg-background">
                    <FileArchiveIcon className="size-5 text-primary" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">
                      {pickedFile
                        ? pickedFile.name
                        : "No local file selected yet"}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {pickedFile
                        ? pickedFile.path
                        : "Selected via native dialog and inspected via plugin-fs stat (zero RAM buffering)."}
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  onPress={handlePickFile}
                  isDisabled={startingUpload}
                >
                  <FolderOpenIcon />
                  {pickedFile ? "Change File" : "Choose File"}
                </Button>
              </div>

              {pickedFile ? (
                <div className="grid gap-3 border-t border-border pt-4 sm:grid-cols-3">
                  <div className="rounded-xl border bg-card px-3 py-2">
                    <p className="text-xs text-muted-foreground">Source Size</p>
                    <p className="text-sm font-semibold">
                      {formatBytes(pickedFile.size)}
                    </p>
                  </div>
                  <div className="rounded-xl border bg-card px-3 py-2">
                    <p className="text-xs text-muted-foreground">
                      Max Chunks (pre-Zstd)
                    </p>
                    <p className="text-sm font-semibold">
                      {estimateChunkCount(pickedFile.size, chunkSizeMib)} part
                      {estimateChunkCount(pickedFile.size, chunkSizeMib) === 1
                        ? ""
                        : "s"}
                    </p>
                  </div>
                  <div className="rounded-xl border bg-card px-3 py-2">
                    <p className="text-xs text-muted-foreground">Split Limit</p>
                    <p className="text-sm font-semibold">{chunkSizeMib} MiB</p>
                  </div>
                </div>
              ) : null}
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium">Destination Chat</span>
                  <Badge variant="outline">Default</Badge>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  isDisabled={refreshingChats}
                  onPress={handleRefreshDialogs}
                >
                  <ArrowsClockwiseIcon
                    className={refreshingChats ? "animate-spin" : ""}
                  />
                  Refresh chats
                </Button>
              </div>
              <Select
                aria-label="Telegram destination chat"
                className="w-full"
                selectedKey={selectedPeerKey}
                onSelectionChange={(key) => {
                  if (key !== null) {
                    void handleSelectDestination(String(key))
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
          </CardContent>

          <CardFooter className="justify-between gap-3 border-t">
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <HardDrivesIcon className="size-4" />
              Streaming disk staging &amp; SHA-256 verification
            </span>
            <Button
              type="button"
              isDisabled={!pickedFile || startingUpload}
              onPress={handleStartUpload}
            >
              {startingUpload ? (
                <>
                  <SpinnerIcon className="animate-spin" />
                  Starting...
                </>
              ) : (
                <>
                  <UploadSimpleIcon />
                  Compress &amp; Upload
                </>
              )}
            </Button>
          </CardFooter>
        </Card>
      </motion.div>

      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold tracking-tight">
            Active Uploads ({activeUploads.length})
          </h2>
        </div>

        {activeUploads.length === 0 ? (
          <Empty className="border bg-card py-10">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <UploadSimpleIcon />
              </EmptyMedia>
              <EmptyTitle>No active uploads</EmptyTitle>
              <EmptyDescription>
                Choose a file above to compress it with Zstd on disk and stream
                1.9 GB parts to Telegram.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="flex flex-col gap-3">
            {activeUploads.map((item) => (
              <Card key={item.id} size="sm">
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <CardTitle className="truncate text-sm">
                        {item.fileName}
                      </CardTitle>
                      <CardDescription className="truncate text-xs">
                        {item.stageLabel || item.status} &bull; {item.peerTitle}
                      </CardDescription>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Badge variant="outline">
                        {item.status === "compressing"
                          ? "Compressing"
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
                    aria-label={`${item.fileName} upload progress`}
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
                  {item.error ? (
                    <p className="flex items-center gap-1 text-xs text-destructive">
                      <WarningCircleIcon className="size-3.5 shrink-0" />
                      {item.error}
                    </p>
                  ) : null}
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
