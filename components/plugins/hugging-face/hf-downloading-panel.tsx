"use client"

import { useState } from "react"
import { AnimatePresence, motion } from "motion/react"
import {
  ArrowLeftIcon,
  ArrowsClockwiseIcon,
  CheckCircleIcon,
  CloudArrowDownIcon,
  PlayIcon,
  SpinnerIcon,
  StopCircleIcon,
  TrashIcon,
  WarningCircleIcon,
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
import { ScrollArea } from "@/components/ui/scroll-area"
import { formatBytes, formatDateTime, formatSpeed } from "@/lib/format"
import {
  hfCancelJob,
  hfDeleteJob,
  hfListJobs,
  hfRetryJob,
} from "@/lib/tauri-api"
import type { HfJobRecord, HfQueueItemRecord } from "@/lib/types"
import { cn } from "@/lib/utils"
import { useAppStore } from "@/stores/app-store"

const ACTIVE_HF_STATUSES = new Set([
  "queued",
  "downloading",
  "uploading",
  "cleaning",
])

function getJobBadgeVariant(
  status: string
): "default" | "secondary" | "destructive" | "outline" {
  if (status === "completed") {
    return "secondary"
  }
  if (status === "failed" || status === "cancelled") {
    return "destructive"
  }
  if (ACTIVE_HF_STATUSES.has(status)) {
    return "default"
  }
  return "outline"
}

function getStageChipLabel(status: string): string {
  switch (status) {
    case "queued":
      return "Queued"
    case "downloading":
      return "Downloading"
    case "uploading":
      return "Uploading"
    case "cleaning":
      return "Cleaning"
    case "completed":
      return "Completed"
    case "cancelled":
      return "Cancelled"
    case "failed":
      return "Failed"
    default:
      return status
  }
}

function getSpeedSourceLabel(job: HfJobRecord): string {
  if (job.status === "downloading") {
    return "Hugging Face CLI"
  }
  if (job.status === "uploading") {
    return "Zstd / MTProto"
  }
  if (job.status === "cleaning") {
    return "Disk & cache cleanup"
  }
  if (job.status === "queued") {
    return "Initializing pipeline"
  }
  return job.storageMode === "save_storage"
    ? "Save Storage Queue"
    : "Normal Method"
}

function getStageHeadline(job: HfJobRecord): string {
  if (job.currentFile) {
    if (job.status === "uploading") {
      return `Uploading ${job.currentFile}`
    }
    if (job.status === "downloading") {
      return `Downloading ${job.currentFile}`
    }
    return `Processing ${job.currentFile}`
  }
  switch (job.status) {
    case "queued":
      return "Preparing Hugging Face worker queue"
    case "cleaning":
      return "Pruning local files & Hugging Face cache"
    case "completed":
      return "All selected files archived to Telegram"
    case "cancelled":
      return "Pipeline stopped and local staging cleared"
    case "failed":
      return "Pipeline interrupted before completion"
    default:
      return `Status: ${job.status}`
  }
}

function getQueueItemDetail(item: HfQueueItemRecord): string {
  if (item.error) {
    return item.error
  }
  switch (item.status) {
    case "pending":
      return "Waiting in SQLite queue"
    case "downloading":
      return "Downloading directly to disk via hf CLI"
    case "uploading":
      return "Streaming Zstd chunks to Telegram"
    case "deleting":
      return "Deleting local file to reclaim storage"
    case "completed":
      return "Uploaded to Telegram"
    case "cancelled":
      return "Cancelled"
    case "failed":
      return "Transfer error"
    default:
      return item.status
  }
}

interface HfDownloadingPanelProps {
  onBackToRepo: () => void
}

export function HfDownloadingPanel({ onBackToRepo }: HfDownloadingPanelProps) {
  const hfJobs = useAppStore((s) => s.hfJobs)
  const setHfJobs = useAppStore((s) => s.setHfJobs)
  const upsertHfJob = useAppStore((s) => s.upsertHfJob)
  const removeHfJob = useAppStore((s) => s.removeHfJob)

  const [cancellingIds, setCancellingIds] = useState<Record<string, boolean>>(
    {}
  )
  const [retryingIds, setRetryingIds] = useState<Record<string, boolean>>({})
  const [deletingIds, setDeletingIds] = useState<Record<string, boolean>>({})

  const handleRefresh = async () => {
    try {
      const jobs = await hfListJobs()
      setHfJobs(jobs)
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : "Failed refreshing Hugging Face jobs."
      )
    }
  }

  const handleCancel = async (job: HfJobRecord) => {
    setCancellingIds((prev) => ({ ...prev, [job.id]: true }))
    try {
      await hfCancelJob(job.id)
      const jobs = await hfListJobs()
      setHfJobs(jobs)
      toast.info(`Stopping ${job.repoId}...`)
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : "Unable to cancel Hugging Face job."
      )
    } finally {
      setCancellingIds((prev) => {
        const next = { ...prev }
        delete next[job.id]
        return next
      })
    }
  }

  const handleRetry = async (job: HfJobRecord) => {
    setRetryingIds((prev) => ({ ...prev, [job.id]: true }))
    try {
      const updated = await hfRetryJob(job.id)
      upsertHfJob(updated)
      toast.success(`Resumed ${job.repoId}`)
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Unable to retry Hugging Face job."
      )
    } finally {
      setRetryingIds((prev) => {
        const next = { ...prev }
        delete next[job.id]
        return next
      })
    }
  }

  const handleDelete = async (job: HfJobRecord) => {
    setDeletingIds((prev) => ({ ...prev, [job.id]: true }))
    try {
      await hfDeleteJob(job.id)
      removeHfJob(job.id)
      toast.success(`Removed ${job.repoId} from queue history.`)
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Unable to remove job record."
      )
    } finally {
      setDeletingIds((prev) => {
        const next = { ...prev }
        delete next[job.id]
        return next
      })
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="flex w-full min-w-0 flex-col gap-5 pt-12"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" variant="ghost" size="sm" onPress={onBackToRepo}>
          <ArrowLeftIcon />
          Back to Repo Input
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onPress={() => void handleRefresh()}
        >
          <ArrowsClockwiseIcon />
          Refresh Queue
        </Button>
      </div>

      {hfJobs.length === 0 ? (
        <Empty className="border bg-card py-12">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CloudArrowDownIcon />
            </EmptyMedia>
            <EmptyTitle>No Hugging Face downloads yet</EmptyTitle>
            <EmptyDescription>
              Scan a repository from the main Hugging Face screen to start a
              Save Storage queue or Normal download.
            </EmptyDescription>
          </EmptyHeader>
          <Button type="button" size="sm" onPress={onBackToRepo}>
            Add Repository Link
          </Button>
        </Empty>
      ) : (
        <ScrollArea className="max-h-[calc(100vh-16.5rem)] w-full min-w-0 overflow-x-hidden overflow-y-auto p-1 pr-3">
          <div className="flex w-full min-w-0 flex-col gap-4">
            <AnimatePresence initial={false}>
              {hfJobs.map((job) => {
                const isActive = ACTIVE_HF_STATUSES.has(job.status)
                const isCancelling = Boolean(cancellingIds[job.id])
                const isRetrying = Boolean(retryingIds[job.id])
                const isDeleting = Boolean(deletingIds[job.id])
                const canRetry =
                  (job.status === "failed" || job.status === "cancelled") &&
                  job.items.length > 0
                const downloadedPct =
                  job.status === "completed"
                    ? 100
                    : Math.max(
                        0,
                        Math.min(
                          100,
                          job.progress > 0
                            ? job.progress
                            : job.totalBytes > 0
                              ? (job.downloadedBytes / job.totalBytes) * 100
                              : job.totalFiles > 0
                                ? (job.completedFiles / job.totalFiles) * 100
                                : 0
                        )
                      )

                const modeLabel =
                  job.storageMode === "save_storage"
                    ? "Save Storage Queue"
                    : "Normal Method"
                const subtitleText = `${modeLabel} • ${job.peerTitle} • ${formatDateTime(job.updatedAt)}`
                const stageHeadline = getStageHeadline(job)
                const stageDetail = job.currentStage || "Standing by"
                const stageTransitionKey = `${job.status}::${job.currentFile ?? "idle"}::${job.retryCount}::${isCancelling}`

                return (
                  <motion.div
                    key={job.id}
                    layout="position"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.18, ease: "easeOut" }}
                    className="w-full min-w-0"
                  >
                    <Card className="w-full min-w-0">
                      <CardHeader className="w-full min-w-0 grid-cols-[minmax(0,1fr)]">
                        <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                          <div className="min-w-0 overflow-hidden">
                            <CardTitle
                              className="block truncate text-base leading-6"
                              title={job.repoId}
                            >
                              {job.repoId}
                            </CardTitle>
                            <CardDescription
                              className="mt-0.5 block truncate text-xs leading-5"
                              title={subtitleText}
                            >
                              {subtitleText}
                            </CardDescription>
                          </div>

                          <div className="flex shrink-0 items-center justify-end gap-1.5">
                            {isActive ? (
                              <Button
                                type="button"
                                variant="destructive"
                                size="sm"
                                isDisabled={isCancelling}
                                onPress={() => void handleCancel(job)}
                                className="border border-destructive/30 whitespace-nowrap"
                              >
                                {isCancelling ? (
                                  <SpinnerIcon className="animate-spin" />
                                ) : (
                                  <StopCircleIcon />
                                )}
                                {isCancelling ? "Stopping..." : "Cancel"}
                              </Button>
                            ) : null}
                            {canRetry ? (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                isDisabled={isRetrying}
                                onPress={() => void handleRetry(job)}
                                className="whitespace-nowrap"
                              >
                                {isRetrying ? (
                                  <SpinnerIcon className="animate-spin" />
                                ) : (
                                  <PlayIcon />
                                )}
                                {isRetrying ? "Resuming..." : "Resume / Retry"}
                              </Button>
                            ) : null}
                            {!isActive ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                isDisabled={isDeleting}
                                aria-label={`Remove ${job.repoId}`}
                                onPress={() => void handleDelete(job)}
                              >
                                <TrashIcon className="text-muted-foreground" />
                              </Button>
                            ) : null}
                          </div>
                        </div>
                      </CardHeader>

                      <CardContent className="flex min-w-0 flex-col gap-3.5">
                        <div className="grid w-full min-w-0 grid-cols-2 gap-2 sm:grid-cols-4">
                          <div className="flex min-w-0 flex-col gap-0.5 overflow-hidden rounded-2xl border bg-muted/20 px-3 py-2">
                            <span className="truncate text-[11px] leading-4 text-muted-foreground">
                              Status
                            </span>
                            <div className="flex h-5 items-center">
                              <Badge
                                variant={getJobBadgeVariant(job.status)}
                                className="h-5 whitespace-nowrap"
                              >
                                {job.status}
                              </Badge>
                            </div>
                            <span
                              className="truncate text-[11px] leading-4 text-muted-foreground tabular-nums"
                              title={
                                job.retryCount > 0
                                  ? `${job.retryCount} auto-retried attempt(s)`
                                  : modeLabel
                              }
                            >
                              {job.retryCount > 0
                                ? `${job.retryCount} auto-retr${job.retryCount === 1 ? "y" : "ies"}`
                                : modeLabel}
                            </span>
                          </div>

                          <div className="flex min-w-0 flex-col gap-0.5 overflow-hidden rounded-2xl border bg-muted/20 px-3 py-2">
                            <span className="truncate text-[11px] leading-4 text-muted-foreground">
                              Downloaded
                            </span>
                            <span className="truncate text-sm leading-5 font-semibold tabular-nums">
                              {downloadedPct.toFixed(1)}%
                            </span>
                            <span
                              className="truncate text-[11px] leading-4 text-muted-foreground tabular-nums"
                              title={`${formatBytes(job.downloadedBytes)} / ${formatBytes(job.totalBytes)}`}
                            >
                              {formatBytes(job.downloadedBytes)} /{" "}
                              {formatBytes(job.totalBytes)}
                            </span>
                          </div>

                          <div className="flex min-w-0 flex-col gap-0.5 overflow-hidden rounded-2xl border bg-muted/20 px-3 py-2">
                            <span className="truncate text-[11px] leading-4 text-muted-foreground">
                              Transfer Speed
                            </span>
                            <span className="truncate text-sm leading-5 font-semibold tabular-nums">
                              {isActive ? formatSpeed(job.speedBps) : "Idle"}
                            </span>
                            <span
                              className="truncate text-[11px] leading-4 text-muted-foreground"
                              title={getSpeedSourceLabel(job)}
                            >
                              {getSpeedSourceLabel(job)}
                            </span>
                          </div>

                          <div className="flex min-w-0 flex-col gap-0.5 overflow-hidden rounded-2xl border bg-muted/20 px-3 py-2">
                            <span className="truncate text-[11px] leading-4 text-muted-foreground">
                              Telegram Queue
                            </span>
                            <span className="truncate text-sm leading-5 font-semibold tabular-nums">
                              {job.completedFiles} / {job.totalFiles} files
                            </span>
                            <span
                              className="truncate text-[11px] leading-4 text-muted-foreground"
                              title={`Destination: ${job.peerTitle}`}
                            >
                              to {job.peerTitle}
                            </span>
                          </div>
                        </div>

                        <div className="flex h-16 w-full min-w-0 items-center gap-3 overflow-hidden rounded-2xl border bg-muted/30 px-3.5 py-2.5">
                          <div className="flex size-8 shrink-0 items-center justify-center rounded-xl border bg-background">
                            {isActive ? (
                              <SpinnerIcon className="size-4 animate-spin text-primary" />
                            ) : job.status === "completed" ? (
                              <CheckCircleIcon
                                className="size-4 text-emerald-500"
                                weight="duotone"
                              />
                            ) : job.status === "cancelled" ? (
                              <StopCircleIcon
                                className="size-4 text-destructive"
                                weight="duotone"
                              />
                            ) : (
                              <WarningCircleIcon
                                className="size-4 text-destructive"
                                weight="duotone"
                              />
                            )}
                          </div>

                          <div className="min-w-0 flex-1 overflow-hidden">
                            <AnimatePresence mode="wait" initial={false}>
                              <motion.div
                                key={stageTransitionKey}
                                initial={{ opacity: 0, y: 6 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -6 }}
                                transition={{ duration: 0.16, ease: "easeOut" }}
                                className="flex min-w-0 flex-col gap-0.5 overflow-hidden"
                              >
                                <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                                  <p
                                    className="truncate text-xs leading-4 font-medium text-foreground"
                                    title={stageHeadline}
                                  >
                                    {isCancelling
                                      ? "Cancelling pipeline..."
                                      : stageHeadline}
                                  </p>
                                  <Badge
                                    variant="outline"
                                    className="h-4 shrink-0 px-1.5 text-[10px] whitespace-nowrap"
                                  >
                                    {isCancelling
                                      ? "Stopping"
                                      : getStageChipLabel(job.status)}
                                  </Badge>
                                </div>
                                <p
                                  className="truncate text-[11px] leading-4 text-muted-foreground tabular-nums"
                                  title={stageDetail}
                                >
                                  {stageDetail}
                                </p>
                              </motion.div>
                            </AnimatePresence>
                          </div>
                        </div>

                        <div className="flex w-full min-w-0 flex-col gap-1.5">
                          <Progress
                            value={downloadedPct}
                            aria-label={`${job.repoId} pipeline progress`}
                          />
                          <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 text-xs text-muted-foreground">
                            <span
                              className="min-w-0 truncate tabular-nums"
                              title={`${formatBytes(job.downloadedBytes)} / ${formatBytes(job.totalBytes)} downloaded • ${job.completedFiles} / ${job.totalFiles} uploaded`}
                            >
                              {formatBytes(job.downloadedBytes)} /{" "}
                              {formatBytes(job.totalBytes)} downloaded &bull;{" "}
                              {job.completedFiles} / {job.totalFiles} uploaded
                            </span>
                            <span className="shrink-0 whitespace-nowrap tabular-nums">
                              {downloadedPct.toFixed(1)}%
                              {isActive
                                ? ` • ${formatSpeed(job.speedBps)}`
                                : ""}
                            </span>
                          </div>
                        </div>

                        <AnimatePresence initial={false}>
                          {job.error ? (
                            <motion.div
                              key="job-error-banner"
                              initial={{ opacity: 0, height: 0 }}
                              animate={{ opacity: 1, height: "auto" }}
                              exit={{ opacity: 0, height: 0 }}
                              transition={{ duration: 0.18, ease: "easeOut" }}
                              className="w-full min-w-0 overflow-hidden"
                            >
                              <ScrollArea className="max-h-20 w-full min-w-0 overflow-x-hidden overflow-y-auto rounded-xl border border-destructive/25 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                                <p className="break-words">{job.error}</p>
                              </ScrollArea>
                            </motion.div>
                          ) : null}
                        </AnimatePresence>

                        {job.items.length > 0 ? (
                          <ScrollArea className="max-h-48 w-full min-w-0 overflow-x-hidden overflow-y-auto rounded-2xl border bg-muted/20 p-2">
                            <div className="flex w-full min-w-0 flex-col gap-1.5">
                              {job.items.map((item) => {
                                const detailText = getQueueItemDetail(item)
                                return (
                                  <div
                                    key={item.id}
                                    className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2.5 rounded-xl border bg-background px-3 py-2 text-xs"
                                  >
                                    <div className="min-w-0 overflow-hidden">
                                      <p
                                        className="truncate leading-4 font-medium"
                                        title={item.relativePath}
                                      >
                                        {item.relativePath}
                                      </p>
                                      <p
                                        className={cn(
                                          "truncate text-[11px] leading-4",
                                          item.error
                                            ? "text-destructive"
                                            : "text-muted-foreground"
                                        )}
                                        title={detailText}
                                      >
                                        {detailText}
                                      </p>
                                    </div>
                                    <div className="flex shrink-0 items-center gap-1.5">
                                      <span className="whitespace-nowrap text-muted-foreground tabular-nums">
                                        {formatBytes(item.sizeBytes)}
                                      </span>
                                      {item.attempts > 1 ? (
                                        <Badge
                                          variant="outline"
                                          className="h-5 whitespace-nowrap tabular-nums"
                                        >
                                          #{item.attempts}
                                        </Badge>
                                      ) : null}
                                      <Badge
                                        variant={getJobBadgeVariant(
                                          item.status
                                        )}
                                        className="h-5 whitespace-nowrap"
                                      >
                                        {item.status}
                                      </Badge>
                                    </div>
                                  </div>
                                )
                              })}
                            </div>
                          </ScrollArea>
                        ) : (
                          <p className="text-xs text-muted-foreground">
                            Temporary queue filenames were cleared from SQLite
                            after completion.
                          </p>
                        )}
                      </CardContent>
                    </Card>
                  </motion.div>
                )
              })}
            </AnimatePresence>
          </div>
        </ScrollArea>
      )}
    </motion.div>
  )
}
