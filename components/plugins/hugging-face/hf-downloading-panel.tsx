"use client"

import { motion } from "motion/react"
import {
  ArrowLeftIcon,
  ArrowsClockwiseIcon,
  CloudArrowDownIcon,
  PlayIcon,
  StopCircleIcon,
  TrashIcon,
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
import type { HfJobRecord } from "@/lib/types"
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

interface HfDownloadingPanelProps {
  onBackToRepo: () => void
}

export function HfDownloadingPanel({ onBackToRepo }: HfDownloadingPanelProps) {
  const hfJobs = useAppStore((s) => s.hfJobs)
  const setHfJobs = useAppStore((s) => s.setHfJobs)
  const upsertHfJob = useAppStore((s) => s.upsertHfJob)
  const removeHfJob = useAppStore((s) => s.removeHfJob)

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
    try {
      await hfCancelJob(job.id)
      toast.info(`Stopping ${job.repoId}...`)
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : "Unable to cancel Hugging Face job."
      )
    }
  }

  const handleRetry = async (job: HfJobRecord) => {
    try {
      const updated = await hfRetryJob(job.id)
      upsertHfJob(updated)
      toast.success(`Resumed ${job.repoId}`)
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Unable to retry Hugging Face job."
      )
    }
  }

  const handleDelete = async (job: HfJobRecord) => {
    try {
      await hfDeleteJob(job.id)
      removeHfJob(job.id)
      toast.success(`Removed ${job.repoId} from queue history.`)
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Unable to remove job record."
      )
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="flex flex-col gap-5 pt-12"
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
        <ScrollArea className="max-h-[calc(100vh-17rem)] pr-2">
          <div className="flex flex-col gap-4">
            {hfJobs.map((job) => {
              const isActive = ACTIVE_HF_STATUSES.has(job.status)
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

              return (
                <Card key={job.id}>
                  <CardHeader>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <CardTitle className="truncate text-base">
                            {job.repoId}
                          </CardTitle>
                          <Badge variant={getJobBadgeVariant(job.status)}>
                            {job.status}
                          </Badge>
                          <Badge variant="outline">
                            {downloadedPct.toFixed(1)}% downloaded
                          </Badge>
                          {isActive ? (
                            <Badge variant="secondary">
                              {formatSpeed(job.speedBps)}
                            </Badge>
                          ) : null}
                          <Badge variant="outline">
                            {job.storageMode === "save_storage"
                              ? "Save Storage Queue"
                              : "Normal Method"}
                          </Badge>
                          <Badge variant="secondary">{job.peerTitle}</Badge>
                          {job.retryCount > 0 ? (
                            <Badge variant="outline">
                              {job.retryCount} auto-retr
                              {job.retryCount === 1 ? "y" : "ies"}
                            </Badge>
                          ) : null}
                        </div>
                        <CardDescription className="mt-1 truncate">
                          {job.currentStage || job.status} &bull;{" "}
                          {formatDateTime(job.updatedAt)}
                        </CardDescription>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {isActive ? (
                          <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            onPress={() => void handleCancel(job)}
                          >
                            <StopCircleIcon />
                            Cancel
                          </Button>
                        ) : null}
                        {canRetry ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onPress={() => void handleRetry(job)}
                          >
                            <PlayIcon />
                            Resume / Retry
                          </Button>
                        ) : null}
                        {!isActive ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Remove ${job.repoId}`}
                            onPress={() => void handleDelete(job)}
                          >
                            <TrashIcon className="text-muted-foreground" />
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  </CardHeader>

                  <CardContent className="flex flex-col gap-3">
                    <div className="flex flex-col gap-1.5">
                      <Progress
                        value={downloadedPct}
                        aria-label={`${job.repoId} pipeline progress`}
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                        <span>
                          {formatBytes(job.downloadedBytes)} /{" "}
                          {formatBytes(job.totalBytes)} downloaded &bull;{" "}
                          {job.completedFiles} / {job.totalFiles} uploaded
                        </span>
                        <span>
                          {downloadedPct.toFixed(1)}%
                          {isActive ? ` • ${formatSpeed(job.speedBps)}` : ""}
                        </span>
                      </div>
                    </div>

                    {job.error ? (
                      <p className="text-xs text-destructive">{job.error}</p>
                    ) : null}

                    {job.items.length > 0 ? (
                      <ScrollArea className="max-h-48 rounded-2xl border bg-muted/20 p-2.5">
                        <div className="flex flex-col gap-1.5">
                          {job.items.map((item) => (
                            <div
                              key={item.id}
                              className="flex items-center justify-between gap-2 rounded-xl border bg-background px-3 py-1.5 text-xs"
                            >
                              <div className="min-w-0 flex-1">
                                <p className="truncate font-medium">
                                  {item.relativePath}
                                </p>
                                {item.error ? (
                                  <p className="truncate text-[11px] text-destructive">
                                    {item.error}
                                  </p>
                                ) : null}
                              </div>
                              <div className="flex shrink-0 items-center gap-2">
                                <span className="text-muted-foreground">
                                  {formatBytes(item.sizeBytes)}
                                </span>
                                {item.attempts > 1 ? (
                                  <Badge variant="outline">
                                    try #{item.attempts}
                                  </Badge>
                                ) : null}
                                <Badge
                                  variant={getJobBadgeVariant(item.status)}
                                >
                                  {item.status}
                                </Badge>
                              </div>
                            </div>
                          ))}
                        </div>
                      </ScrollArea>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        Temporary queue filenames were cleared from SQLite after
                        completion.
                      </p>
                    )}
                  </CardContent>
                </Card>
              )
            })}
          </div>
        </ScrollArea>
      )}
    </motion.div>
  )
}
