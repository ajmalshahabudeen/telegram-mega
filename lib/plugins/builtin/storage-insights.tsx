"use client"

import { ChartBarIcon, DownloadSimpleIcon } from "@phosphor-icons/react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Progress } from "@/components/ui/progress"
import { formatBytes } from "@/lib/format"
import type {
  DialogPluginDefinition,
  PluginPanelProps,
} from "@/lib/plugins/types"
import { useAppStore } from "@/stores/app-store"

function StorageInsightsPanel({ onClose, navigateToTab }: PluginPanelProps) {
  const cloudFiles = useAppStore((s) => s.cloudFiles)
  const transfers = useAppStore((s) => s.transfers)

  const totalOriginalBytes = cloudFiles.reduce(
    (sum, item) => sum + item.originalSize,
    0
  )
  const totalCompressedBytes = cloudFiles.reduce(
    (sum, item) => sum + item.compressedSize,
    0
  )
  const totalChunks = cloudFiles.reduce(
    (sum, item) => sum + Math.max(1, item.chunkCount),
    0
  )
  const savedBytes = Math.max(0, totalOriginalBytes - totalCompressedBytes)
  const savedPercent =
    totalOriginalBytes > 0
      ? Math.round((savedBytes / totalOriginalBytes) * 100)
      : 0

  const completedCount = transfers.filter(
    (t) => t.status === "completed"
  ).length
  const failedCount = transfers.filter(
    (t) => t.status === "failed" || t.status === "cancelled"
  ).length

  const chatMap = new Map<
    string,
    { key: string; title: string; count: number; compressedBytes: number }
  >()
  for (const file of cloudFiles) {
    const key = `${file.peerId}:${file.peerTitle}`
    const existing = chatMap.get(key)
    if (existing) {
      existing.count += 1
      existing.compressedBytes += file.compressedSize
    } else {
      chatMap.set(key, {
        key,
        title: file.peerTitle || "Saved Messages",
        count: 1,
        compressedBytes: file.compressedSize,
      })
    }
  }

  const chatBreakdown = Array.from(chatMap.values()).sort(
    (a, b) => b.compressedBytes - a.compressedBytes
  )
  const largestArchives = [...cloudFiles]
    .sort((a, b) => b.originalSize - a.originalSize)
    .slice(0, 5)

  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border bg-muted/30 px-3.5 py-2.5">
          <p className="text-xs text-muted-foreground">Indexed Archives</p>
          <p className="text-lg font-semibold">{cloudFiles.length}</p>
          <p className="text-xs text-muted-foreground">
            {totalChunks} chunk part{totalChunks === 1 ? "" : "s"}
          </p>
        </div>

        <div className="rounded-2xl border bg-muted/30 px-3.5 py-2.5">
          <p className="text-xs text-muted-foreground">Telegram Footprint</p>
          <p className="text-lg font-semibold">
            {formatBytes(totalCompressedBytes)}
          </p>
          <p className="text-xs text-muted-foreground">
            From {formatBytes(totalOriginalBytes)} raw
          </p>
        </div>

        <div className="rounded-2xl border bg-muted/30 px-3.5 py-2.5">
          <p className="text-xs text-muted-foreground">Zstd Savings</p>
          <p className="text-lg font-semibold">{savedPercent}%</p>
          <p className="text-xs text-muted-foreground">
            {formatBytes(savedBytes)} saved
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary">{completedCount} completed transfers</Badge>
        {failedCount > 0 ? (
          <Badge variant="outline">{failedCount} failed or cancelled</Badge>
        ) : null}
      </div>

      {cloudFiles.length === 0 ? (
        <Empty className="border bg-muted/20 py-8">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ChartBarIcon />
            </EmptyMedia>
            <EmptyTitle>No archived files to analyze</EmptyTitle>
            <EmptyDescription>
              Upload a file or sync manifests from Telegram to inspect Zstd
              compression ratios and per-chat usage.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          <div className="flex flex-col gap-2.5">
            <p className="text-xs font-medium text-muted-foreground">
              Distribution by Destination Chat
            </p>
            <div className="flex flex-col gap-2.5 rounded-2xl border bg-muted/20 p-3.5">
              {chatBreakdown.map((chat) => {
                const share =
                  totalCompressedBytes > 0
                    ? Math.round(
                        (chat.compressedBytes / totalCompressedBytes) * 100
                      )
                    : 0
                return (
                  <div key={chat.key} className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-medium">{chat.title}</span>
                      <span className="shrink-0 text-muted-foreground">
                        {chat.count} file{chat.count === 1 ? "" : "s"} &bull;{" "}
                        {formatBytes(chat.compressedBytes)} ({share}%)
                      </span>
                    </div>
                    <Progress
                      value={share}
                      aria-label={`${chat.title} storage share`}
                    />
                  </div>
                )
              })}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <p className="text-xs font-medium text-muted-foreground">
              Largest Archives
            </p>
            <div className="flex flex-col gap-1.5">
              {largestArchives.map((file) => {
                const ratio =
                  file.originalSize > 0 && file.compressedSize > 0
                    ? Math.round(
                        (1 - file.compressedSize / file.originalSize) * 100
                      )
                    : 0
                return (
                  <div
                    key={file.id}
                    className="flex items-center justify-between gap-3 rounded-xl border bg-background px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium">{file.fileName}</p>
                      <p className="truncate text-muted-foreground">
                        {file.peerTitle} &bull; {file.chunkCount} part
                        {file.chunkCount === 1 ? "" : "s"}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="text-muted-foreground">
                        {formatBytes(file.compressedSize)}
                      </span>
                      {ratio > 0 ? (
                        <Badge variant="outline">-{ratio}%</Badge>
                      ) : null}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </>
      )}

      <div className="flex justify-end gap-2 border-t pt-4">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onPress={() => {
            onClose()
            navigateToTab("download")
          }}
        >
          <DownloadSimpleIcon />
          Open Downloads
        </Button>
        <Button type="button" size="sm" onPress={onClose}>
          Done
        </Button>
      </div>
    </div>
  )
}

export const storageInsightsPlugin: DialogPluginDefinition = {
  id: "storage-insights",
  name: "Storage Insights",
  shortDescription: "Zstd savings and per-chat usage breakdown",
  description:
    "Analyzes your indexed SQLite cloud archives to show Zstd compression savings, chunk counts, and per-chat Telegram usage.",
  version: "1.0.0",
  category: "analytics",
  icon: ChartBarIcon,
  badge: "Built-in",
  kind: "dialog",
  dialogClassName: "sm:max-w-xl",
  Panel: StorageInsightsPanel,
}
