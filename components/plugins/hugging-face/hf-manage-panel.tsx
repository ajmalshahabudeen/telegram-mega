"use client"

import { useEffect, useState } from "react"
import { motion } from "motion/react"
import {
  ArrowLeftIcon,
  ArrowsClockwiseIcon,
  ArrowSquareOutIcon,
  KeyIcon,
  PowerIcon,
  SpinnerIcon,
  TerminalIcon,
  TrashIcon,
} from "@phosphor-icons/react"
import { toast } from "sonner"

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
import { ScrollArea } from "@/components/ui/scroll-area"
import { Switch } from "@/components/ui/switch"
import { formatBytes } from "@/lib/format"
import {
  getAppProcessInfo,
  hfCheckCli,
  hfClearDownloadsAndCaches,
  hfClearToken,
  hfGetCacheSummary,
  hfListJobs,
  hfSaveAndVerifyToken,
  openExternalUrl,
  probeHfCliViaShell,
  relaunchApp,
  removeLocalDirectory,
} from "@/lib/tauri-api"
import type { AppProcessInfo, HfCacheSummary, HfCliStatus } from "@/lib/types"
import { useAppStore } from "@/stores/app-store"

const HF_TOKENS_URL = "https://huggingface.co/settings/tokens"
const HF_CLI_DOCS_URL = "https://github.com/huggingface/huggingface_hub"

interface HfManagePanelProps {
  onBackToRepo: () => void
}

export function HfManagePanel({ onBackToRepo }: HfManagePanelProps) {
  const hfToken = useAppStore((s) => s.hfToken)
  const setHfToken = useAppStore((s) => s.setHfToken)
  const setHfJobs = useAppStore((s) => s.setHfJobs)

  const [newToken, setNewToken] = useState("")
  const [savingToken, setSavingToken] = useState(false)
  const [clearingToken, setClearingToken] = useState(false)

  const [cliStatus, setCliStatus] = useState<HfCliStatus | null>(null)
  const [shellProbe, setShellProbe] = useState<string | null>(null)
  const [procInfo, setProcInfo] = useState<AppProcessInfo | null>(null)
  const [checkingCli, setCheckingCli] = useState(true)

  const [cacheSummary, setCacheSummary] = useState<HfCacheSummary | null>(null)
  const [pruneSystemCache, setPruneSystemCache] = useState(true)
  const [clearingCache, setClearingCache] = useState(false)

  const fetchAllDiagnostics = async () => {
    const [cli, shellOut, proc, cache] = await Promise.all([
      hfCheckCli(),
      probeHfCliViaShell(),
      getAppProcessInfo(),
      hfGetCacheSummary(),
    ])
    return { cli, shellOut, proc, cache }
  }

  const refreshDiagnostics = async () => {
    setCheckingCli(true)
    try {
      const { cli, shellOut, proc, cache } = await fetchAllDiagnostics()
      setCliStatus(cli)
      setShellProbe(shellOut)
      setProcInfo(proc)
      setCacheSummary(cache)
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed checking HF diagnostics."
      )
    } finally {
      setCheckingCli(false)
    }
  }

  useEffect(() => {
    let active = true
    const load = async () => {
      try {
        const { cli, shellOut, proc, cache } = await fetchAllDiagnostics()
        if (!active) {
          return
        }
        setCliStatus(cli)
        setShellProbe(shellOut)
        setProcInfo(proc)
        setCacheSummary(cache)
      } catch (err) {
        if (active) {
          toast.error(
            err instanceof Error
              ? err.message
              : "Failed checking HF diagnostics."
          )
        }
      } finally {
        if (active) {
          setCheckingCli(false)
        }
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [])

  const handleSaveToken = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newToken.trim()) {
      return
    }
    setSavingToken(true)
    try {
      const summary = await hfSaveAndVerifyToken(newToken.trim())
      setHfToken(summary)
      setNewToken("")
      toast.success("Hugging Face token verified and saved.")
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed verifying HF token."
      )
    } finally {
      setSavingToken(false)
    }
  }

  const handleClearToken = async () => {
    setClearingToken(true)
    try {
      const summary = await hfClearToken()
      setHfToken(summary)
      toast.success("Cleared saved Hugging Face token from SQLite.")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed clearing token.")
    } finally {
      setClearingToken(false)
    }
  }

  const handleClearDownloadsAndCaches = async () => {
    setClearingCache(true)
    try {
      const updatedSummary = await hfClearDownloadsAndCaches(pruneSystemCache)
      if (updatedSummary.stagingDir) {
        await removeLocalDirectory(updatedSummary.stagingDir)
      }
      const [freshCache, freshJobs] = await Promise.all([
        hfGetCacheSummary(),
        hfListJobs(),
      ])
      setCacheSummary(freshCache)
      setHfJobs(freshJobs)
      toast.success("Cleared Hugging Face downloads, temp queue, and caches.")
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : "Failed clearing downloads & caches."
      )
    } finally {
      setClearingCache(false)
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
          isDisabled={checkingCli}
          onPress={() => void refreshDiagnostics()}
        >
          <ArrowsClockwiseIcon className={checkingCli ? "animate-spin" : ""} />
          Refresh Diagnostics
        </Button>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2">
                <KeyIcon className="size-4 text-primary" />
                Hugging Face Token
              </CardTitle>
              <CardDescription>
                Manage your SQLite-persisted Hugging Face access token.
              </CardDescription>
            </div>
            <Badge variant={hfToken?.verified ? "secondary" : "outline"}>
              {hfToken?.username
                ? `@${hfToken.username}`
                : hfToken?.skipped
                  ? "Public Only"
                  : "Not Verified"}
            </Badge>
          </div>
        </CardHeader>

        <form onSubmit={handleSaveToken}>
          <CardContent className="flex flex-col gap-3">
            {hfToken?.tokenMasked ? (
              <p className="text-xs text-muted-foreground">
                Current saved token:{" "}
                <code className="rounded bg-muted px-1.5 py-0.5 text-foreground">
                  {hfToken.tokenMasked}
                </code>
              </p>
            ) : null}

            <div className="flex flex-col gap-2">
              <Label htmlFor="hf-manage-token">Replace / Set Token</Label>
              <div className="flex flex-wrap gap-2">
                <Input
                  id="hf-manage-token"
                  type="password"
                  value={newToken}
                  onChange={(e) => setNewToken(e.target.value)}
                  placeholder="hf_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                  className="min-w-52 flex-1"
                />
                <Button
                  type="submit"
                  size="sm"
                  isDisabled={savingToken || !newToken.trim()}
                >
                  {savingToken ? (
                    <>
                      <SpinnerIcon className="animate-spin" />
                      Verifying...
                    </>
                  ) : (
                    "Verify & Save"
                  )}
                </Button>
              </div>
            </div>
          </CardContent>

          <CardFooter className="mt-2 flex-wrap justify-between gap-2 border-t">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onPress={() => void openExternalUrl(HF_TOKENS_URL)}
            >
              <ArrowSquareOutIcon />
              Open HF Tokens Page
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              isDisabled={clearingToken}
              onPress={() => void handleClearToken()}
            >
              <TrashIcon />
              Clear Saved Token
            </Button>
          </CardFooter>
        </form>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2">
                <TerminalIcon className="size-4 text-primary" />
                hf CLI &amp; Process Reliability
              </CardTitle>
              <CardDescription>
                Uses Tauri Shell process groups for reliable downloads and clean
                cancellation.
              </CardDescription>
            </div>
            <Badge variant={cliStatus?.available ? "secondary" : "destructive"}>
              {cliStatus?.available ? "hf CLI Ready" : "CLI Missing"}
            </Badge>
          </div>
        </CardHeader>

        <CardContent className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border bg-muted/30 px-3 py-2">
            <p className="text-xs text-muted-foreground">Executable</p>
            <p className="truncate text-sm font-medium">
              {cliStatus?.executable ?? "Not found"}
            </p>
          </div>
          <div className="rounded-xl border bg-muted/30 px-3 py-2">
            <p className="text-xs text-muted-foreground">CLI Version</p>
            <p className="truncate text-sm font-medium">
              {cliStatus?.version ?? shellProbe ?? "—"}
            </p>
          </div>
          <div className="rounded-xl border bg-muted/30 px-3 py-2">
            <p className="text-xs text-muted-foreground">App Process</p>
            <p className="truncate text-sm font-medium">
              {procInfo
                ? `PID ${procInfo.pid} (${procInfo.os}/${procInfo.arch})`
                : "Desktop"}
            </p>
          </div>
        </CardContent>

        <CardFooter className="flex-wrap justify-between gap-2 border-t">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onPress={() => void openExternalUrl(HF_CLI_DOCS_URL)}
          >
            <ArrowSquareOutIcon />
            huggingface_hub Docs
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onPress={() => void relaunchApp()}
          >
            <PowerIcon />
            Relaunch App
          </Button>
        </CardFooter>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <TrashIcon className="size-4 text-primary" />
            Downloads &amp; Hugging Face Cache Cleanup
          </CardTitle>
          <CardDescription>
            Clear leftover staging downloads, temp queue entries, and local
            Hugging Face caches.
          </CardDescription>
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border bg-muted/30 px-3 py-2">
              <p className="text-xs text-muted-foreground">
                Plugin Staging Footprint
              </p>
              <p className="text-sm font-semibold">
                {cacheSummary
                  ? `${formatBytes(cacheSummary.stagingBytes)} (${cacheSummary.stagingFileCount} file(s))`
                  : "—"}
              </p>
            </div>
            <div className="rounded-xl border bg-muted/30 px-3 py-2">
              <p className="text-xs text-muted-foreground">Staging Location</p>
              <p className="truncate text-xs font-medium">
                {cacheSummary?.stagingDir ?? "—"}
              </p>
            </div>
          </div>

          {cacheSummary?.systemCacheOutput ? (
            <div className="flex flex-col gap-1.5 rounded-2xl border bg-muted/20 p-3">
              <p className="text-xs font-medium text-muted-foreground">
                System HF Cache Scan (`hf cache ls/scan`)
              </p>
              <ScrollArea className="max-h-36">
                <pre className="text-[11px] whitespace-pre-wrap text-muted-foreground">
                  {cacheSummary.systemCacheOutput}
                </pre>
              </ScrollArea>
            </div>
          ) : null}

          <div className="flex items-center justify-between rounded-2xl border bg-muted/30 px-4 py-3">
            <div className="pr-4">
              <p className="text-sm font-medium">
                Also prune system Hugging Face cache
              </p>
              <p className="text-xs text-muted-foreground">
                Runs{" "}
                <code className="rounded bg-muted px-1 py-0.5 text-[11px] text-foreground">
                  hf cache prune
                </code>{" "}
                for incomplete or detached Hub revisions when supported.
              </p>
            </div>
            <Switch
              aria-label="Prune system Hugging Face cache"
              isSelected={pruneSystemCache}
              onChange={setPruneSystemCache}
            />
          </div>
        </CardContent>

        <CardFooter className="justify-end border-t">
          <AlertDialogTrigger>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              isDisabled={clearingCache}
            >
              {clearingCache ? (
                <>
                  <SpinnerIcon className="animate-spin" />
                  Clearing...
                </>
              ) : (
                <>
                  <TrashIcon />
                  Clear All Downloads &amp; HF Caches
                </>
              )}
            </Button>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  Clear Hugging Face downloads and caches?
                </AlertDialogTitle>
                <AlertDialogDescription>
                  This deletes all finished job directories under the Hugging
                  Face plugin staging area, removes finished queue records from
                  SQLite, and prunes incomplete Hugging Face cache revisions.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  variant="destructive"
                  onPress={() => void handleClearDownloadsAndCaches()}
                >
                  Clear Downloads &amp; Caches
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialogTrigger>
        </CardFooter>
      </Card>
    </motion.div>
  )
}
