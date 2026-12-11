"use client"

import { useMemo, useState } from "react"
import { AnimatePresence, motion } from "motion/react"
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckCircleIcon,
  CloudArrowDownIcon,
  CubeIcon,
  DatabaseIcon,
  FolderOpenIcon,
  HardDrivesIcon,
  MagnifyingGlassIcon,
  PackageIcon,
  SpinnerIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react"
import { toast } from "sonner"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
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
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { ScrollArea } from "@/components/ui/scroll-area"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { resolveDialogOptions } from "@/lib/dialogs"
import { formatBytes } from "@/lib/format"
import {
  ensureDirectoryExists,
  hfCalculateStorage,
  hfScanRepo,
  hfStartJob,
  pickDirectory,
} from "@/lib/tauri-api"
import type {
  HfRepoFile,
  HfRepoScanResult,
  HfStorageEstimate,
} from "@/lib/types"
import { cn } from "@/lib/utils"
import { useAppStore } from "@/stores/app-store"

type WizardStep = "input" | "configure" | "storage"

interface HfRepoWizardProps {
  onJobStarted: () => void
  onExitPlugin: () => void
}

export function HfRepoWizard({
  onJobStarted,
  onExitPlugin,
}: HfRepoWizardProps) {
  const settings = useAppStore((s) => s.settings)
  const dialogs = useAppStore((s) => s.dialogs)
  const upsertHfJob = useAppStore((s) => s.upsertHfJob)

  const [step, setStep] = useState<WizardStep>("input")
  const [repoInput, setRepoInput] = useState("")
  const [repoType, setRepoType] = useState<
    "auto" | "model" | "dataset" | "space"
  >("auto")
  const [revision, setRevision] = useState("")
  const [scanning, setScanning] = useState(false)

  const [scanResult, setScanResult] = useState<HfRepoScanResult | null>(null)
  const [downloadScope, setDownloadScope] = useState<"repo" | "files">("repo")
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set())
  const [fileQuery, setFileQuery] = useState("")

  const [localDirDraft, setLocalDirDraft] = useState<string | null>(null)
  const [selectedPeerDraft, setSelectedPeerDraft] = useState<string | null>(
    null
  )
  const [calculatingStorage, setCalculatingStorage] = useState(false)

  const [storageEstimate, setStorageEstimate] =
    useState<HfStorageEstimate | null>(null)
  const [storageMode, setStorageMode] = useState<"save_storage" | "normal">(
    "save_storage"
  )
  const [startingJob, setStartingJob] = useState(false)

  const dialogOptions = resolveDialogOptions(dialogs, settings)
  const defaultPeerId = settings?.targetPeerId ?? 0
  const selectedPeerKey =
    selectedPeerDraft ??
    String(
      dialogOptions.some((d) => d.peerId === defaultPeerId)
        ? defaultPeerId
        : dialogOptions[0].peerId
    )
  const selectedDialog =
    dialogOptions.find((d) => String(d.peerId) === selectedPeerKey) ??
    dialogOptions[0]

  const effectiveLocalDir = localDirDraft ?? settings?.downloadDir ?? ""

  const filteredFiles = useMemo(() => {
    if (!scanResult) {
      return []
    }
    const q = fileQuery.trim().toLowerCase()
    if (!q) {
      return scanResult.files
    }
    return scanResult.files.filter((f) => f.path.toLowerCase().includes(q))
  }, [scanResult, fileQuery])

  const extensionFilters = useMemo(() => {
    if (!scanResult) {
      return []
    }
    const counts = new Map<string, number>()
    for (const file of scanResult.files) {
      const idx = file.path.lastIndexOf(".")
      if (idx > 0) {
        const ext = file.path.slice(idx).toLowerCase()
        if (ext.length <= 14) {
          counts.set(ext, (counts.get(ext) ?? 0) + 1)
        }
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([ext]) => ext)
  }, [scanResult])

  const selectedFiles: HfRepoFile[] = useMemo(() => {
    if (!scanResult) {
      return []
    }
    if (downloadScope === "repo") {
      return scanResult.files
    }
    return scanResult.files.filter((f) => selectedPaths.has(f.path))
  }, [scanResult, downloadScope, selectedPaths])

  const selectedTotalBytes = useMemo(
    () => selectedFiles.reduce((acc, file) => acc + file.size, 0),
    [selectedFiles]
  )

  const handleScanRepo = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!repoInput.trim()) {
      toast.error("Paste a Hugging Face repository URL or repo ID.")
      return
    }
    setScanning(true)
    try {
      const result = await hfScanRepo({
        repoInput: repoInput.trim(),
        repoType: repoType === "auto" ? undefined : repoType,
        revision: revision.trim() || undefined,
      })
      setScanResult(result)
      setDownloadScope("repo")
      setSelectedPaths(new Set(result.files.map((f) => f.path)))
      setFileQuery("")
      setStorageEstimate(null)
      setStep("configure")
      toast.success(
        `Scanned ${result.repoId}: ${result.totalFiles} file(s) (${formatBytes(result.totalSizeBytes)})`
      )
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed scanning repository."
      )
    } finally {
      setScanning(false)
    }
  }

  const handleBrowseSaveDir = async () => {
    try {
      const picked = await pickDirectory(
        "Choose local folder for temporary Hugging Face downloads"
      )
      if (picked) {
        await ensureDirectoryExists(picked)
        setLocalDirDraft(picked)
      }
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : "Failed picking download directory."
      )
    }
  }

  const toggleFileSelection = (path: string, checked: boolean) => {
    setSelectedPaths((prev) => {
      const next = new Set(prev)
      if (checked) {
        next.add(path)
      } else {
        next.delete(path)
      }
      return next
    })
  }

  const handleCalculateStorage = async () => {
    if (selectedFiles.length === 0) {
      toast.error("Select at least one file to continue.")
      return
    }
    if (!effectiveLocalDir.trim()) {
      toast.error("Choose where to save files temporarily on disk.")
      return
    }
    setCalculatingStorage(true)
    try {
      await ensureDirectoryExists(effectiveLocalDir.trim())
      const estimate = await hfCalculateStorage(
        effectiveLocalDir.trim(),
        selectedFiles
      )
      setStorageEstimate(estimate)
      setStorageMode(
        estimate.normalFits &&
          downloadScope === "files" &&
          selectedFiles.length === 1
          ? "normal"
          : "save_storage"
      )
      setStep("storage")
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed calculating disk storage."
      )
    } finally {
      setCalculatingStorage(false)
    }
  }

  const handleStartJob = async () => {
    if (!scanResult || !storageEstimate || selectedFiles.length === 0) {
      return
    }
    setStartingJob(true)
    try {
      const job = await hfStartJob({
        repoId: scanResult.repoId,
        repoType: scanResult.repoType,
        revision: scanResult.revision,
        downloadScope,
        storageMode,
        localDir: storageEstimate.localDir,
        files: selectedFiles,
        targetPeerId: selectedDialog.peerId,
        targetPeerTitle: selectedDialog.title,
      })
      upsertHfJob(job)
      toast.success(
        `Started ${storageMode === "save_storage" ? "Save Storage queue" : "Normal download"} for ${scanResult.repoId}`
      )
      setStep("input")
      setScanResult(null)
      setStorageEstimate(null)
      onJobStarted()
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed starting Hugging Face job."
      )
    } finally {
      setStartingJob(false)
    }
  }

  return (
    <div className="mx-auto flex min-h-[calc(100vh-14rem)] w-full max-w-3xl flex-col justify-center py-4">
      <AnimatePresence mode="wait">
        {step === "input" ? (
          <motion.div
            key="hf-step-input"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.2 }}
            className="flex flex-col gap-5"
          >
            <div className="flex flex-col items-center gap-2 text-center">
              <div className="flex size-12 items-center justify-center rounded-2xl border bg-card shadow-xs">
                <CubeIcon className="size-6 text-primary" weight="duotone" />
              </div>
              <h1 className="text-2xl font-semibold tracking-tight">
                Hugging Face &rarr; Telegram Bridge
              </h1>
              <p className="max-w-xl text-sm text-muted-foreground">
                Paste any Hugging Face model, dataset, or space link. Files are
                downloaded directly onto disk via{" "}
                <code className="rounded bg-muted px-1 py-0.5 text-xs text-foreground">
                  hf
                </code>{" "}
                CLI, streamed to Telegram, and deleted cleanly afterwards.
              </p>
            </div>

            <Card>
              <form onSubmit={handleScanRepo}>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <CloudArrowDownIcon className="size-4 text-primary" />
                    Add Hugging Face Repository Link
                  </CardTitle>
                  <CardDescription>
                    Accepts full URLs (huggingface.co/...) or repo IDs like{" "}
                    <code className="rounded bg-muted px-1 py-0.5 text-xs text-foreground">
                      meta-llama/Llama-3.2-1B
                    </code>
                    .
                  </CardDescription>
                </CardHeader>

                <CardContent className="mt-2 flex flex-col gap-4">
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="hf-repo-link">Repository URL or ID</Label>
                    <Input
                      id="hf-repo-link"
                      value={repoInput}
                      onChange={(e) => setRepoInput(e.target.value)}
                      placeholder="https://huggingface.co/owner/repo or owner/repo"
                      disabled={scanning}
                      autoFocus
                      required
                    />
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="flex flex-col gap-2">
                      <Label>Repository Type</Label>
                      <Select
                        aria-label="Hugging Face repository type"
                        className="w-full"
                        selectedKey={repoType}
                        onSelectionChange={(key) => {
                          if (key !== null) {
                            setRepoType(
                              String(key) as
                                "auto" | "model" | "dataset" | "space"
                            )
                          }
                        }}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem id="auto" textValue="Auto detect">
                            Auto detect from link
                          </SelectItem>
                          <SelectItem id="model" textValue="Model">
                            Model repository
                          </SelectItem>
                          <SelectItem id="dataset" textValue="Dataset">
                            Dataset repository
                          </SelectItem>
                          <SelectItem id="space" textValue="Space">
                            Space repository
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="flex flex-col gap-2">
                      <Label htmlFor="hf-revision-input">
                        Revision / Branch (optional)
                      </Label>
                      <Input
                        id="hf-revision-input"
                        value={revision}
                        onChange={(e) => setRevision(e.target.value)}
                        placeholder="Default (main)"
                        disabled={scanning}
                      />
                    </div>
                  </div>
                </CardContent>

                <CardFooter className="mt-4 justify-between gap-2 border-t">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onPress={onExitPlugin}
                  >
                    <ArrowLeftIcon />
                    Exit Plugin
                  </Button>
                  <Button
                    type="submit"
                    isDisabled={scanning || !repoInput.trim()}
                  >
                    {scanning ? (
                      <>
                        <SpinnerIcon className="animate-spin" />
                        Scanning Repository...
                      </>
                    ) : (
                      <>
                        Scan Repository
                        <ArrowRightIcon />
                      </>
                    )}
                  </Button>
                </CardFooter>
              </form>
            </Card>
          </motion.div>
        ) : null}

        {step === "configure" && scanResult ? (
          <motion.div
            key="hf-step-configure"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.2 }}
            className="flex flex-col gap-4"
          >
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle className="truncate">
                        {scanResult.repoId}
                      </CardTitle>
                      <Badge variant="secondary">{scanResult.repoType}</Badge>
                      <Badge variant="outline">{scanResult.revision}</Badge>
                      {scanResult.isPrivate ? (
                        <Badge variant="outline">Private</Badge>
                      ) : null}
                      {scanResult.isGated ? (
                        <Badge variant="outline">Gated</Badge>
                      ) : null}
                    </div>
                    <CardDescription className="mt-1">
                      Scanned {scanResult.totalFiles} file(s) totaling{" "}
                      {formatBytes(scanResult.totalSizeBytes)}.
                    </CardDescription>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onPress={() => setStep("input")}
                  >
                    <ArrowLeftIcon />
                    Change Repo
                  </Button>
                </div>
              </CardHeader>

              <CardContent className="flex flex-col gap-5">
                <div className="flex flex-col gap-2.5">
                  <Label>1. Choose What to Download</Label>
                  <RadioGroup
                    aria-label="Download scope"
                    value={downloadScope}
                    onChange={(val) =>
                      setDownloadScope(val === "files" ? "files" : "repo")
                    }
                    className="grid gap-3 sm:grid-cols-2"
                  >
                    <label
                      className={cn(
                        "flex cursor-pointer items-start gap-3 rounded-2xl border p-3.5 transition-colors",
                        downloadScope === "repo"
                          ? "border-primary bg-primary/5"
                          : "bg-muted/20 hover:bg-muted/40"
                      )}
                    >
                      <RadioGroupItem value="repo" className="mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium">Whole Repository</p>
                        <p className="text-xs text-muted-foreground">
                          All {scanResult.totalFiles} files (
                          {formatBytes(scanResult.totalSizeBytes)})
                        </p>
                      </div>
                    </label>

                    <label
                      className={cn(
                        "flex cursor-pointer items-start gap-3 rounded-2xl border p-3.5 transition-colors",
                        downloadScope === "files"
                          ? "border-primary bg-primary/5"
                          : "bg-muted/20 hover:bg-muted/40"
                      )}
                    >
                      <RadioGroupItem value="files" className="mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium">
                          Single / Selected Files
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Pick individual files from the repo list
                        </p>
                      </div>
                    </label>
                  </RadioGroup>
                </div>

                {downloadScope === "files" ? (
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="flex flex-col gap-2.5 rounded-2xl border bg-muted/20 p-3.5"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative min-w-44 flex-1">
                        <MagnifyingGlassIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                        <Input
                          value={fileQuery}
                          onChange={(e) => setFileQuery(e.target.value)}
                          placeholder="Filter files by name or extension..."
                          className="pl-9"
                        />
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onPress={() =>
                          setSelectedPaths((prev) => {
                            const next = new Set(prev)
                            for (const f of filteredFiles) {
                              next.add(f.path)
                            }
                            return next
                          })
                        }
                      >
                        Select Filtered ({filteredFiles.length})
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onPress={() => setSelectedPaths(new Set())}
                      >
                        Clear
                      </Button>
                    </div>

                    {extensionFilters.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs text-muted-foreground">
                          Quick filter:
                        </span>
                        {extensionFilters.map((ext) => (
                          <Button
                            key={ext}
                            type="button"
                            variant={
                              fileQuery === ext ? "secondary" : "outline"
                            }
                            size="xs"
                            onPress={() =>
                              setFileQuery(fileQuery === ext ? "" : ext)
                            }
                          >
                            {ext}
                          </Button>
                        ))}
                      </div>
                    ) : null}

                    <ScrollArea className="max-h-60 pr-1">
                      <div className="flex flex-col gap-1.5">
                        {filteredFiles.map((file) => {
                          const checked = selectedPaths.has(file.path)
                          return (
                            <label
                              key={file.path}
                              className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border bg-background px-3 py-2 text-xs hover:bg-muted/40"
                            >
                              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                <Checkbox
                                  isSelected={checked}
                                  onChange={(isSel) =>
                                    toggleFileSelection(file.path, isSel)
                                  }
                                />
                                <span className="truncate font-medium">
                                  {file.path}
                                </span>
                              </div>
                              <span className="shrink-0 text-muted-foreground">
                                {formatBytes(file.size)}
                              </span>
                            </label>
                          )
                        })}
                      </div>
                    </ScrollArea>

                    <p className="text-xs text-muted-foreground">
                      Selected {selectedFiles.length} of {scanResult.totalFiles}{" "}
                      file(s) &bull; {formatBytes(selectedTotalBytes)}
                    </p>
                  </motion.div>
                ) : null}

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="hf-save-dir">
                      2. Where to Save Files Temporarily
                    </Label>
                    <div className="flex gap-2">
                      <Input
                        id="hf-save-dir"
                        value={effectiveLocalDir}
                        onChange={(e) => setLocalDirDraft(e.target.value)}
                        placeholder="Select local staging directory"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        onPress={() => void handleBrowseSaveDir()}
                      >
                        <FolderOpenIcon />
                        Browse
                      </Button>
                    </div>
                  </div>

                  <div className="flex flex-col gap-2">
                    <Label>3. Telegram Destination Chat</Label>
                    <Select
                      aria-label="Telegram destination chat"
                      className="w-full"
                      selectedKey={selectedPeerKey}
                      onSelectionChange={(key) => {
                        if (key !== null) {
                          setSelectedPeerDraft(String(key))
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
                </div>
              </CardContent>

              <CardFooter className="justify-between gap-3 border-t">
                <span className="text-xs text-muted-foreground">
                  {selectedFiles.length} file(s) &bull;{" "}
                  {formatBytes(selectedTotalBytes)}
                </span>
                <Button
                  type="button"
                  isDisabled={
                    calculatingStorage ||
                    selectedFiles.length === 0 ||
                    !effectiveLocalDir.trim()
                  }
                  onPress={() => void handleCalculateStorage()}
                >
                  {calculatingStorage ? (
                    <>
                      <SpinnerIcon className="animate-spin" />
                      Calculating Storage...
                    </>
                  ) : (
                    <>
                      Calculate Storage
                      <ArrowRightIcon />
                    </>
                  )}
                </Button>
              </CardFooter>
            </Card>
          </motion.div>
        ) : null}

        {step === "storage" && scanResult && storageEstimate ? (
          <motion.div
            key="hf-step-storage"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.2 }}
            className="flex flex-col gap-4"
          >
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <CardTitle className="flex items-center gap-2">
                      <HardDrivesIcon className="size-4 text-primary" />
                      Storage Analysis &amp; Download Method
                    </CardTitle>
                    <CardDescription>
                      Target folder: {storageEstimate.localDir} &bull;
                      Destination: {selectedDialog.title}
                    </CardDescription>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onPress={() => setStep("configure")}
                  >
                    <ArrowLeftIcon />
                    Back
                  </Button>
                </div>
              </CardHeader>

              <CardContent className="flex flex-col gap-5">
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-2xl border bg-muted/30 px-3.5 py-2.5">
                    <p className="text-xs text-muted-foreground">
                      Total Payload ({storageEstimate.totalFiles} file
                      {storageEstimate.totalFiles === 1 ? "" : "s"})
                    </p>
                    <p className="text-lg font-semibold">
                      {formatBytes(storageEstimate.totalRequiredBytes)}
                    </p>
                  </div>

                  <div className="rounded-2xl border bg-muted/30 px-3.5 py-2.5">
                    <p className="text-xs text-muted-foreground">
                      Largest Single File
                    </p>
                    <p className="text-lg font-semibold">
                      {formatBytes(storageEstimate.largestFileBytes)}
                    </p>
                  </div>

                  <div className="rounded-2xl border bg-muted/30 px-3.5 py-2.5">
                    <p className="text-xs text-muted-foreground">
                      Free Drive Space
                    </p>
                    <p className="text-lg font-semibold">
                      {formatBytes(storageEstimate.availableDiskBytes)}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col gap-2.5">
                  <Label>Select Execution Mode</Label>
                  <RadioGroup
                    aria-label="Storage execution method"
                    value={storageMode}
                    onChange={(val) =>
                      setStorageMode(
                        val === "normal" ? "normal" : "save_storage"
                      )
                    }
                    className="grid gap-3"
                  >
                    <label
                      className={cn(
                        "flex cursor-pointer items-start gap-3 rounded-2xl border p-4 transition-colors",
                        storageMode === "save_storage"
                          ? "border-primary bg-primary/5"
                          : "bg-muted/20 hover:bg-muted/40"
                      )}
                    >
                      <RadioGroupItem value="save_storage" className="mt-1" />
                      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 text-sm font-semibold">
                            <DatabaseIcon className="size-4 text-primary" />
                            Save Storage Method (One-by-One Temp DB Queue)
                          </span>
                          <div className="flex items-center gap-1.5">
                            <Badge variant="secondary">Recommended</Badge>
                            <Badge
                              variant={
                                storageEstimate.saveStorageFits
                                  ? "outline"
                                  : "destructive"
                              }
                            >
                              {storageEstimate.saveStorageFits
                                ? "Fits Disk"
                                : "Low Space"}
                            </Badge>
                          </div>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Stores file names temporarily in SQLite, downloads one
                          file via{" "}
                          <code className="rounded bg-muted px-1 py-0.5 text-[11px] text-foreground">
                            hf
                          </code>
                          , uploads directly to Telegram, deletes the local file
                          to reclaim space, and processes the next item in the
                          queue.
                        </p>
                        <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
                          <span>
                            Peak disk needed:{" "}
                            <strong className="text-foreground">
                              ~
                              {formatBytes(
                                storageEstimate.estimatedSaveStoragePeakBytes
                              )}
                            </strong>
                          </span>
                          {storageEstimate.diskSpaceSavedBytes > 0 ? (
                            <span className="text-primary">
                              Saves{" "}
                              {formatBytes(storageEstimate.diskSpaceSavedBytes)}{" "}
                              peak space
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </label>

                    <label
                      className={cn(
                        "flex cursor-pointer items-start gap-3 rounded-2xl border p-4 transition-colors",
                        storageMode === "normal"
                          ? "border-primary bg-primary/5"
                          : "bg-muted/20 hover:bg-muted/40"
                      )}
                    >
                      <RadioGroupItem value="normal" className="mt-1" />
                      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 text-sm font-semibold">
                            <PackageIcon className="size-4 text-primary" />
                            Normal Method (Download Entire Selection First)
                          </span>
                          <Badge
                            variant={
                              storageEstimate.normalFits
                                ? "outline"
                                : "destructive"
                            }
                          >
                            {storageEstimate.normalFits
                              ? "Fits Disk"
                              : "Exceeds Free Space"}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Downloads all selected files (or the entire repo) onto
                          disk in one pass via{" "}
                          <code className="rounded bg-muted px-1 py-0.5 text-[11px] text-foreground">
                            hf download
                          </code>
                          , then uploads everything to Telegram and clears
                          downloads &amp; HF caches after finishing.
                        </p>
                        <div className="pt-1 text-xs">
                          Peak disk needed:{" "}
                          <strong className="text-foreground">
                            ~
                            {formatBytes(
                              storageEstimate.estimatedNormalPeakBytes
                            )}
                          </strong>
                        </div>
                      </div>
                    </label>
                  </RadioGroup>
                </div>

                {(storageMode === "normal" && !storageEstimate.normalFits) ||
                (storageMode === "save_storage" &&
                  !storageEstimate.saveStorageFits) ? (
                  <Alert variant="destructive">
                    <WarningCircleIcon />
                    <AlertTitle>Insufficient free disk space</AlertTitle>
                    <AlertDescription>
                      The selected method needs more space than currently free
                      on this drive (
                      {formatBytes(storageEstimate.availableDiskBytes)}
                      ). Consider choosing Save Storage mode or picking another
                      drive.
                    </AlertDescription>
                  </Alert>
                ) : null}
              </CardContent>

              <CardFooter className="justify-between gap-3 border-t">
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <CheckCircleIcon className="size-4 text-primary" />
                  Auto-retry &amp; post-completion cache cleanup enabled
                </span>
                <Button
                  type="button"
                  isDisabled={startingJob}
                  onPress={() => void handleStartJob()}
                >
                  {startingJob ? (
                    <>
                      <SpinnerIcon className="animate-spin" />
                      Starting Pipeline...
                    </>
                  ) : (
                    <>
                      Start Download &amp; Upload
                      <ArrowRightIcon />
                    </>
                  )}
                </Button>
              </CardFooter>
            </Card>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  )
}
