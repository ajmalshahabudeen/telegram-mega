"use client"

import { useEffect, useState } from "react"
import { AnimatePresence, motion } from "motion/react"
import {
  CloudArrowDownIcon,
  SlidersHorizontalIcon,
  SpinnerIcon,
} from "@phosphor-icons/react"
import { toast } from "sonner"

import { HfDownloadingPanel } from "@/components/plugins/hugging-face/hf-downloading-panel"
import { HfManagePanel } from "@/components/plugins/hugging-face/hf-manage-panel"
import { HfRepoWizard } from "@/components/plugins/hugging-face/hf-repo-wizard"
import { HfTokenSetup } from "@/components/plugins/hugging-face/hf-token-setup"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import type { PluginPanelProps } from "@/lib/plugins"
import { hfGetTokenSummary, hfListJobs } from "@/lib/tauri-api"
import { cn } from "@/lib/utils"
import { useAppStore } from "@/stores/app-store"

type HfSideSection = "scanner" | "downloading" | "manage"

const ACTIVE_STATUSES = new Set([
  "queued",
  "downloading",
  "uploading",
  "cleaning",
])

export function HuggingFacePluginView({ onClose }: PluginPanelProps) {
  const hfToken = useAppStore((s) => s.hfToken)
  const hfJobs = useAppStore((s) => s.hfJobs)
  const setHfToken = useAppStore((s) => s.setHfToken)
  const setHfJobs = useAppStore((s) => s.setHfJobs)

  const [bootstrapping, setBootstrapping] = useState(true)
  const [section, setSection] = useState<HfSideSection>("scanner")

  useEffect(() => {
    let active = true
    const load = async () => {
      try {
        const [summary, jobs] = await Promise.all([
          hfGetTokenSummary(),
          hfListJobs(),
        ])
        if (active) {
          setHfToken(summary)
          setHfJobs(jobs)
        }
      } catch (err) {
        if (active) {
          toast.error(
            err instanceof Error
              ? err.message
              : "Failed loading Hugging Face plugin state."
          )
        }
      } finally {
        if (active) {
          setBootstrapping(false)
        }
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [setHfToken, setHfJobs])

  const activeJobsCount = hfJobs.filter((j) =>
    ACTIVE_STATUSES.has(j.status)
  ).length

  if (bootstrapping && !hfToken) {
    return (
      <div className="flex min-h-[calc(100vh-14rem)] items-center justify-center p-6">
        <div className="flex items-center gap-3 rounded-2xl border bg-card px-5 py-4 shadow-xs">
          <SpinnerIcon className="size-5 animate-spin text-primary" />
          <span className="text-sm font-medium">
            Loading Hugging Face plugin...
          </span>
        </div>
      </div>
    )
  }

  if (!hfToken?.configured) {
    return <HfTokenSetup onExitPlugin={onClose} />
  }

  const toggleSideSection = (target: "downloading" | "manage") => {
    setSection((prev) => (prev === target ? "scanner" : target))
  }

  return (
    <div className="relative w-full min-w-0">
      <motion.div
        aria-label="Hugging Face side controls"
        initial={{ opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: "spring", stiffness: 360, damping: 28 }}
        className="fixed top-12 right-5 z-30 flex items-center gap-1 rounded-full border border-border bg-card/95 p-1 shadow-lg backdrop-blur-md"
      >
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-pressed={section === "downloading"}
          onPress={() => toggleSideSection("downloading")}
          className={cn(
            "relative h-8 rounded-full px-3 transition-colors",
            section === "downloading"
              ? "text-primary-foreground hover:bg-transparent hover:text-primary-foreground"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          {section === "downloading" ? (
            <motion.span
              layoutId="hf-side-pill"
              transition={{ type: "spring", stiffness: 420, damping: 32 }}
              className="absolute inset-0 -z-10 rounded-full bg-primary"
            />
          ) : null}
          <CloudArrowDownIcon
            className={activeJobsCount > 0 ? "animate-pulse" : ""}
            weight={section === "downloading" ? "fill" : "regular"}
          />
          <span>Downloading</span>
          {activeJobsCount > 0 ? (
            <Badge
              variant={section === "downloading" ? "secondary" : "default"}
              className="ml-0.5 h-4 px-1.5 text-[10px]"
            >
              {activeJobsCount}
            </Badge>
          ) : null}
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-pressed={section === "manage"}
          onPress={() => toggleSideSection("manage")}
          className={cn(
            "relative h-8 rounded-full px-3 transition-colors",
            section === "manage"
              ? "text-primary-foreground hover:bg-transparent hover:text-primary-foreground"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          {section === "manage" ? (
            <motion.span
              layoutId="hf-side-pill"
              transition={{ type: "spring", stiffness: 420, damping: 32 }}
              className="absolute inset-0 -z-10 rounded-full bg-primary"
            />
          ) : null}
          <SlidersHorizontalIcon
            weight={section === "manage" ? "fill" : "regular"}
          />
          <span>Manage</span>
        </Button>
      </motion.div>

      <AnimatePresence mode="wait">
        {section === "scanner" ? (
          <motion.div
            key="hf-view-scanner"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.16 }}
            className="w-full min-w-0"
          >
            <HfRepoWizard
              onJobStarted={() => setSection("downloading")}
              onExitPlugin={onClose}
            />
          </motion.div>
        ) : null}

        {section === "downloading" ? (
          <motion.div
            key="hf-view-downloading"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.16 }}
            className="w-full min-w-0"
          >
            <HfDownloadingPanel onBackToRepo={() => setSection("scanner")} />
          </motion.div>
        ) : null}

        {section === "manage" ? (
          <motion.div
            key="hf-view-manage"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.16 }}
            className="w-full min-w-0"
          >
            <HfManagePanel onBackToRepo={() => setSection("scanner")} />
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  )
}
