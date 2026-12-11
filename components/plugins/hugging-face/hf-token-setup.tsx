"use client"

import { useState } from "react"
import { motion } from "motion/react"
import {
  ArrowLeftIcon,
  ArrowSquareOutIcon,
  CubeIcon,
  KeyIcon,
  ShieldCheckIcon,
  SpinnerIcon,
} from "@phosphor-icons/react"
import { toast } from "sonner"

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"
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
import {
  hfSaveAndVerifyToken,
  hfSkipTokenSetup,
  openExternalUrl,
} from "@/lib/tauri-api"
import { useAppStore } from "@/stores/app-store"

const HF_TOKENS_URL = "https://huggingface.co/settings/tokens"

interface HfTokenSetupProps {
  onExitPlugin: () => void
}

export function HfTokenSetup({ onExitPlugin }: HfTokenSetupProps) {
  const setHfToken = useAppStore((s) => s.setHfToken)

  const [token, setToken] = useState("")
  const [busy, setBusy] = useState(false)
  const [skipping, setSkipping] = useState(false)

  const handleOpenWebsite = async () => {
    try {
      await openExternalUrl(HF_TOKENS_URL)
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : "Unable to open Hugging Face tokens page."
      )
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!token.trim()) {
      toast.error("Paste your Hugging Face access token first.")
      return
    }
    setBusy(true)
    try {
      const summary = await hfSaveAndVerifyToken(token.trim())
      setHfToken(summary)
      toast.success(
        summary.username
          ? `Connected to Hugging Face as @${summary.username}`
          : "Hugging Face token verified and saved to SQLite."
      )
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : "Failed verifying Hugging Face token."
      )
    } finally {
      setBusy(false)
    }
  }

  const handleSkip = async () => {
    setSkipping(true)
    try {
      const summary = await hfSkipTokenSetup()
      setHfToken(summary)
      toast.info("Continuing without token (public repositories only).")
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed updating token preference."
      )
    } finally {
      setSkipping(false)
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className="mx-auto flex min-h-[calc(100vh-14rem)] w-full max-w-2xl flex-col justify-center gap-5 py-4"
    >
      <div className="flex items-center justify-between">
        <Button type="button" variant="ghost" size="sm" onPress={onExitPlugin}>
          <ArrowLeftIcon />
          Back to Drive
        </Button>
        <Badge variant="outline">Direct Disk Bridge</Badge>
      </div>

      <div className="flex flex-col items-center gap-2 text-center">
        <div className="flex size-12 items-center justify-center rounded-2xl border bg-card shadow-xs">
          <CubeIcon className="size-6 text-primary" weight="duotone" />
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Connect Hugging Face
        </h1>
        <p className="max-w-lg text-sm text-muted-foreground">
          Save your Hugging Face access token in local SQLite so{" "}
          <code className="rounded bg-muted px-1 py-0.5 text-xs text-foreground">
            hf
          </code>{" "}
          CLI can download public, private, and gated repos directly onto disk,
          upload them to Telegram, and clean local storage automatically.
        </p>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2">
                <KeyIcon className="size-4 text-primary" />
                Hugging Face Access Token
              </CardTitle>
              <CardDescription>
                Stored locally in telegram_mega.db and passed only via HF_TOKEN
                environment variable to the CLI.
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onPress={() => void handleOpenWebsite()}
            >
              <ArrowSquareOutIcon />
              Open Hugging Face
            </Button>
          </div>
        </CardHeader>

        <form onSubmit={handleSubmit}>
          <CardContent className="flex flex-col gap-3">
            <div className="flex flex-col gap-2">
              <Label htmlFor="hf-token-input">User Access Token</Label>
              <Input
                id="hf-token-input"
                type="password"
                placeholder="hf_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                disabled={busy || skipping}
                required
              />
            </div>
          </CardContent>

          <CardFooter className="mt-2 flex-wrap justify-between gap-2 border-t">
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <ShieldCheckIcon className="size-4 text-primary" />
              Zero RAM file buffering
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                isDisabled={busy || skipping}
                onPress={() => void handleSkip()}
              >
                {skipping ? "Saving..." : "Public Repos Only"}
              </Button>
              <Button
                type="submit"
                isDisabled={busy || skipping || !token.trim()}
              >
                {busy ? (
                  <>
                    <SpinnerIcon className="animate-spin" />
                    Verifying...
                  </>
                ) : (
                  "Verify & Save Token"
                )}
              </Button>
            </div>
          </CardFooter>
        </form>
      </Card>

      <Accordion defaultExpandedKeys={["hf-token-guide"]}>
        <AccordionItem id="hf-token-guide">
          <AccordionTrigger>
            How to obtain your Hugging Face access token
          </AccordionTrigger>
          <AccordionContent className="flex flex-col gap-3 text-sm text-muted-foreground">
            <ol className="list-inside list-decimal space-y-1.5">
              <li>
                Open{" "}
                <span className="font-medium text-foreground">
                  huggingface.co/settings/tokens
                </span>{" "}
                using the button below and sign in to your Hugging Face account.
              </li>
              <li>
                Click{" "}
                <span className="font-medium text-foreground">
                  Create new token
                </span>{" "}
                and select{" "}
                <span className="font-medium text-foreground">Read</span> role
                (or a Fine-grained token with repository read permissions).
              </li>
              <li>
                Copy the generated{" "}
                <code className="rounded bg-muted px-1.5 py-0.5 text-xs text-foreground">
                  hf_...
                </code>{" "}
                token and paste it above.
              </li>
            </ol>
            <div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onPress={() => void handleOpenWebsite()}
              >
                <ArrowSquareOutIcon />
                Open huggingface.co/settings/tokens
              </Button>
            </div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </motion.div>
  )
}
