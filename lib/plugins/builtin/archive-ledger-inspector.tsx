"use client"

import { useMemo, useState } from "react"
import {
  CheckIcon,
  CopyIcon,
  FileCodeIcon,
  MagnifyingGlassIcon,
} from "@phosphor-icons/react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import { formatBytes, formatDateTime } from "@/lib/format"
import type {
  DialogPluginDefinition,
  PluginPanelProps,
} from "@/lib/plugins/types"
import { useAppStore } from "@/stores/app-store"

function ArchiveLedgerInspectorPanel({ onClose }: PluginPanelProps) {
  const cloudFiles = useAppStore((s) => s.cloudFiles)
  const [query, setQuery] = useState("")
  const [copied, setCopied] = useState(false)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) {
      return cloudFiles
    }
    return cloudFiles.filter(
      (item) =>
        item.fileName.toLowerCase().includes(q) ||
        item.peerTitle.toLowerCase().includes(q) ||
        (item.sha256 ?? "").toLowerCase().includes(q)
    )
  }, [cloudFiles, query])

  const exportPayload = useMemo(
    () =>
      JSON.stringify(
        filtered.map((item) => ({
          id: item.id,
          fileName: item.fileName,
          originalSize: item.originalSize,
          compressedSize: item.compressedSize,
          compressionLevel: item.compressionLevel,
          sha256: item.sha256,
          peerId: item.peerId,
          peerTitle: item.peerTitle,
          createdAt: item.createdAt,
          chunks: item.chunks.map((chunk) => ({
            chunkIndex: chunk.chunkIndex,
            chunkName: chunk.chunkName,
            chunkSize: chunk.chunkSize,
            sha256: chunk.sha256,
            telegramMessageId: chunk.telegramMessageId,
          })),
        })),
        null,
        2
      ),
    [filtered]
  )

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(exportPayload)
      setCopied(true)
      toast.success(
        `Copied ${filtered.length} archive manifest${filtered.length === 1 ? "" : "s"} to clipboard.`
      )
      window.setTimeout(() => setCopied(false), 1800)
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Unable to copy manifest JSON."
      )
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <MagnifyingGlassIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by file name, chat title, or SHA-256..."
            className="pl-9"
          />
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          isDisabled={filtered.length === 0}
          onPress={() => void handleCopyJson()}
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
          {copied ? "Copied" : "Copy JSON"}
        </Button>
      </div>

      {filtered.length === 0 ? (
        <Empty className="border bg-muted/20 py-8">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FileCodeIcon />
            </EmptyMedia>
            <EmptyTitle>
              {cloudFiles.length === 0
                ? "No cloud manifests indexed"
                : "No matching archives"}
            </EmptyTitle>
            <EmptyDescription>
              {cloudFiles.length === 0
                ? "Upload an archive or sync from Telegram first to inspect manifest metadata."
                : "Try clearing or changing your search filter."}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ScrollArea className="max-h-72 pr-1">
          <div className="flex flex-col gap-2">
            {filtered.map((file) => (
              <div
                key={file.id}
                className="flex flex-col gap-1.5 rounded-xl border bg-muted/20 px-3 py-2.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium">{file.fileName}</span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Badge variant="secondary">{file.peerTitle}</Badge>
                    <Badge variant="outline">
                      {file.chunkCount} part{file.chunkCount === 1 ? "" : "s"}
                    </Badge>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground">
                  <span>
                    {formatBytes(file.originalSize)} &rarr;{" "}
                    {formatBytes(file.compressedSize)} &bull; Zstd L
                    {file.compressionLevel}
                  </span>
                  <span>{formatDateTime(file.createdAt)}</span>
                </div>
                {file.sha256 ? (
                  <code className="truncate rounded bg-background px-1.5 py-0.5 text-[11px] text-muted-foreground">
                    SHA-256: {file.sha256}
                  </code>
                ) : null}
              </div>
            ))}
          </div>
        </ScrollArea>
      )}

      <div className="flex items-center justify-between border-t pt-4">
        <span className="text-xs text-muted-foreground">
          Showing {filtered.length} of {cloudFiles.length} indexed archive
          {cloudFiles.length === 1 ? "" : "s"}
        </span>
        <Button type="button" size="sm" onPress={onClose}>
          Close
        </Button>
      </div>
    </div>
  )
}

export const archiveLedgerInspectorPlugin: DialogPluginDefinition = {
  id: "archive-ledger-inspector",
  name: "Archive Ledger Inspector",
  shortDescription: "Search SHA-256 hashes & export manifest JSON",
  description:
    "Searches indexed cloud archives, inspects chunk message metadata and SHA-256 hashes, and exports structured manifest JSON to your clipboard.",
  version: "1.0.0",
  category: "tools",
  icon: FileCodeIcon,
  badge: "JSON",
  kind: "dialog",
  dialogClassName: "sm:max-w-xl",
  Panel: ArchiveLedgerInspectorPanel,
}
