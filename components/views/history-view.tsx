"use client"

import { useState } from "react"
import { motion } from "motion/react"
import {
  ArrowsClockwiseIcon,
  ClockCounterClockwiseIcon,
  DownloadSimpleIcon,
  FolderOpenIcon,
  StopCircleIcon,
  TrashIcon,
  UploadSimpleIcon,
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { formatBytes, formatDateTime, formatSpeed } from "@/lib/format"
import { revealInExplorer } from "@/lib/tauri-api"
import type { TransferRecord } from "@/lib/types"
import { useAppStore } from "@/stores/app-store"

type HistoryFilter = "all" | "upload" | "download"

const ACTIVE_STATUSES = new Set([
  "queued",
  "compressing",
  "uploading",
  "downloading",
  "decompressing",
])

function getStatusVariant(
  status: string
): "default" | "secondary" | "destructive" | "outline" {
  if (status === "completed") {
    return "secondary"
  }
  if (status === "failed" || status === "cancelled") {
    return "destructive"
  }
  if (ACTIVE_STATUSES.has(status)) {
    return "default"
  }
  return "outline"
}

export function HistoryView() {
  const transfers = useAppStore((s) => s.transfers)
  const refreshHistory = useAppStore((s) => s.refreshHistory)
  const removeTransfer = useAppStore((s) => s.removeTransfer)
  const cancelActiveTransfer = useAppStore((s) => s.cancelActiveTransfer)

  const [filter, setFilter] = useState<HistoryFilter>("all")
  const [refreshing, setRefreshing] = useState(false)

  const handleRefresh = async () => {
    setRefreshing(true)
    try {
      await refreshHistory()
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to refresh history."
      )
    } finally {
      setRefreshing(false)
    }
  }

  const handleReveal = async (path: string | null) => {
    if (!path) {
      return
    }
    try {
      await revealInExplorer(path)
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Unable to reveal local file."
      )
    }
  }

  const handleDelete = async (item: TransferRecord) => {
    try {
      await removeTransfer(item.id)
      toast.success(`Removed ${item.fileName} from local history.`)
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to delete transfer record."
      )
    }
  }

  const renderList = (items: TransferRecord[]) => {
    if (items.length === 0) {
      return (
        <Empty className="border bg-card py-12">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ClockCounterClockwiseIcon />
            </EmptyMedia>
            <EmptyTitle>No transfers recorded</EmptyTitle>
            <EmptyDescription>
              Uploads, chunked downloads, and Telegram archive sync entries will
              appear here from SQLite.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )
    }

    return (
      <div className="flex flex-col gap-3">
        {items.map((item) => {
          const isActive = ACTIVE_STATUSES.has(item.status)
          const localPath =
            item.kind === "download" ? item.destPath : item.sourcePath
          const KindIcon =
            item.kind === "download" ? DownloadSimpleIcon : UploadSimpleIcon

          return (
            <Card key={item.id} size="sm">
              <CardContent className="flex flex-col gap-3 py-1">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl border bg-muted/50">
                      <KindIcon className="size-4 text-primary" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-sm font-medium">
                          {item.fileName}
                        </p>
                        <Badge variant={getStatusVariant(item.status)}>
                          {item.status}
                        </Badge>
                        <Badge variant="outline">
                          {item.completedChunks}/{item.chunkCount} chunks
                        </Badge>
                      </div>
                      <p className="truncate text-xs text-muted-foreground">
                        {item.kind === "upload" ? "Upload to" : "Download from"}{" "}
                        {item.peerTitle} &bull; Original{" "}
                        {formatBytes(item.originalSize)}
                        {item.compressedSize > 0
                          ? ` • Zstd ${formatBytes(item.compressedSize)}`
                          : ""}{" "}
                        &bull; {formatDateTime(item.updatedAt)}
                      </p>
                      {item.stageLabel && isActive ? (
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {item.stageLabel} ({formatSpeed(item.speedBps)})
                        </p>
                      ) : null}
                      {item.error ? (
                        <p className="mt-1 text-xs text-destructive">
                          {item.error}
                        </p>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {localPath ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Show ${item.fileName} in folder`}
                        onPress={() => void handleReveal(localPath)}
                      >
                        <FolderOpenIcon />
                      </Button>
                    ) : null}
                    {isActive ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Cancel ${item.fileName}`}
                        onPress={() => void cancelActiveTransfer(item.id)}
                      >
                        <StopCircleIcon className="text-destructive" />
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Remove ${item.fileName} from history`}
                        onPress={() => void handleDelete(item)}
                      >
                        <TrashIcon className="text-muted-foreground" />
                      </Button>
                    )}
                  </div>
                </div>

                {isActive ? (
                  <Progress
                    value={Math.max(0, Math.min(100, item.progress))}
                    aria-label={`${item.fileName} transfer progress`}
                  />
                ) : null}
              </CardContent>
            </Card>
          )
        })}
      </div>
    )
  }

  const uploadItems = transfers.filter((t) => t.kind === "upload")
  const downloadItems = transfers.filter((t) => t.kind === "download")

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="flex flex-col gap-5"
    >
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2">
                <ClockCounterClockwiseIcon className="size-4 text-primary" />
                Transfer History
              </CardTitle>
              <CardDescription>
                Persisted SQLite log of compressed uploads, chunked downloads,
                and SHA-256 verification status.
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              isDisabled={refreshing}
              onPress={handleRefresh}
            >
              <ArrowsClockwiseIcon
                className={refreshing ? "animate-spin" : ""}
              />
              Refresh
            </Button>
          </div>
        </CardHeader>
      </Card>

      <Tabs
        selectedKey={filter}
        onSelectionChange={(key) => setFilter(String(key) as HistoryFilter)}
      >
        <TabsList>
          <TabsTrigger id="all">All ({transfers.length})</TabsTrigger>
          <TabsTrigger id="upload">Uploads ({uploadItems.length})</TabsTrigger>
          <TabsTrigger id="download">
            Downloads ({downloadItems.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent id="all" className="mt-3">
          {renderList(transfers)}
        </TabsContent>
        <TabsContent id="upload" className="mt-3">
          {renderList(uploadItems)}
        </TabsContent>
        <TabsContent id="download" className="mt-3">
          {renderList(downloadItems)}
        </TabsContent>
      </Tabs>
    </motion.div>
  )
}
