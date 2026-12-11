"use client"

import { useState } from "react"
import { AnimatePresence, motion } from "motion/react"
import {
  ArrowLeftIcon,
  ArrowSquareOutIcon,
  CheckCircleIcon,
  KeyIcon,
  LockKeyIcon,
  PhoneIcon,
  ShieldCheckIcon,
  SpinnerIcon,
  TelegramLogoIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react"
import { toast } from "sonner"

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"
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
import { Input } from "@/components/ui/input"
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp"
import { Label } from "@/components/ui/label"
import { openExternalUrl } from "@/lib/tauri-api"
import { useAppStore } from "@/stores/app-store"

const TELEGRAM_API_PORTAL_URL = "https://my.telegram.org/auth"

export function AuthScreen() {
  const authPhase = useAppStore((s) => s.authPhase)
  const authBusy = useAppStore((s) => s.authBusy)
  const authError = useAppStore((s) => s.authError)
  const credentials = useAppStore((s) => s.credentials)
  const twoFaHint = useAppStore((s) => s.twoFaHint)
  const wsConnected = useAppStore((s) => s.wsConnected)
  const clearAuthError = useAppStore((s) => s.clearAuthError)
  const requestCode = useAppStore((s) => s.requestCode)
  const verifyCode = useAppStore((s) => s.verifyCode)
  const verifyPassword = useAppStore((s) => s.verifyPassword)
  const logout = useAppStore((s) => s.logout)

  const [apiIdDraft, setApiIdDraft] = useState<string | null>(null)
  const [apiHash, setApiHash] = useState("")
  const [phoneDraft, setPhoneDraft] = useState<string | null>(null)
  const [code, setCode] = useState("")
  const [password, setPassword] = useState("")

  const apiIdValue =
    apiIdDraft ?? (credentials ? String(credentials.apiId) : "")
  const phoneValue = phoneDraft ?? credentials?.phone ?? ""

  const handleOpenPortal = async () => {
    try {
      await openExternalUrl(TELEGRAM_API_PORTAL_URL)
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : "Unable to open my.telegram.org in your browser."
      )
    }
  }

  const handleRequestCode = async (e: React.FormEvent) => {
    e.preventDefault()
    clearAuthError()

    const parsedApiId = Number.parseInt(apiIdValue.trim(), 10)
    if (!Number.isFinite(parsedApiId) || parsedApiId <= 0) {
      toast.error("Please enter a valid numeric Telegram API ID.")
      return
    }
    if (!apiHash.trim() || apiHash.trim().length < 16) {
      toast.error("Please enter your full Telegram API Hash.")
      return
    }
    if (!phoneValue.trim()) {
      toast.error("Please enter your phone number in international format.")
      return
    }

    try {
      await requestCode(parsedApiId, apiHash.trim(), phoneValue.trim())
    } catch {
      // authError is already captured in store state
    }
  }

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault()
    clearAuthError()

    const normalized = code.trim()
    if (normalized.length < 4) {
      toast.error("Enter the verification code sent to your Telegram app.")
      return
    }

    try {
      await verifyCode(normalized)
    } catch {
      // authError is already captured in store state
    }
  }

  const handleVerifyPassword = async (e: React.FormEvent) => {
    e.preventDefault()
    clearAuthError()

    if (!password) {
      toast.error("Enter your Telegram 2FA password.")
      return
    }

    try {
      await verifyPassword(password)
    } catch {
      // authError is already captured in store state
    }
  }

  const handleResetToApi = async () => {
    clearAuthError()
    setCode("")
    setPassword("")
    await logout(false)
  }

  return (
    <div className="mx-auto flex min-h-full w-full max-w-2xl flex-col justify-center gap-6 px-4 py-8">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
        className="flex flex-col items-center gap-2 text-center"
      >
        <div className="flex size-12 items-center justify-center rounded-2xl border bg-card text-foreground shadow-xs">
          <TelegramLogoIcon className="size-6" weight="duotone" />
        </div>
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">
            Connect Telegram MTProto
          </h1>
          <Badge variant={wsConnected ? "secondary" : "outline"}>
            {wsConnected ? "Realtime ready" : "Desktop engine"}
          </Badge>
        </div>
        <p className="max-w-lg text-sm text-muted-foreground">
          Enter your Telegram API credentials once. They are saved locally in
          SQLite alongside your MTProto session so large files can be compressed
          with Zstd and split into 1.9 GB chunks directly on disk.
        </p>
      </motion.div>

      <AnimatePresence mode="wait">
        {authError ? (
          <motion.div
            key="auth-error"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18 }}
          >
            <Alert variant="destructive">
              <WarningCircleIcon />
              <AlertTitle>Authentication error</AlertTitle>
              <AlertDescription>{authError}</AlertDescription>
            </Alert>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <AnimatePresence mode="wait">
        {authPhase === "needs_api" || authPhase === "connecting" ? (
          <motion.div
            key="step-api"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.22 }}
            className="flex flex-col gap-4"
          >
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="flex items-center gap-2">
                      <KeyIcon className="size-4 text-primary" />
                      Telegram API Credentials
                    </CardTitle>
                    <CardDescription>
                      Required by Telegram MTProto (`grammers`). Credentials
                      stay inside local SQLite storage.
                    </CardDescription>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onPress={handleOpenPortal}
                  >
                    <ArrowSquareOutIcon />
                    Get API at my.telegram.org
                  </Button>
                </div>
              </CardHeader>

              <form onSubmit={handleRequestCode}>
                <CardContent className="flex flex-col gap-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="flex flex-col gap-2">
                      <Label htmlFor="telegram-api-id">API ID</Label>
                      <Input
                        id="telegram-api-id"
                        inputMode="numeric"
                        placeholder="e.g. 12345678"
                        value={apiIdValue}
                        onChange={(e) => {
                          clearAuthError()
                          setApiIdDraft(e.target.value)
                        }}
                        disabled={authBusy}
                        required
                      />
                    </div>
                    <div className="flex flex-col gap-2">
                      <Label htmlFor="telegram-phone">
                        Phone Number (with country code)
                      </Label>
                      <div className="relative">
                        <PhoneIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                        <Input
                          id="telegram-phone"
                          type="tel"
                          placeholder="+15551234567"
                          className="pl-9"
                          value={phoneValue}
                          onChange={(e) => {
                            clearAuthError()
                            setPhoneDraft(e.target.value)
                          }}
                          disabled={authBusy}
                          required
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor="telegram-api-hash">API Hash</Label>
                      {credentials ? (
                        <span className="text-xs text-muted-foreground">
                          Saved in SQLite: {credentials.apiHashMasked}
                        </span>
                      ) : null}
                    </div>
                    <Input
                      id="telegram-api-hash"
                      type="password"
                      placeholder="32-character api_hash from my.telegram.org"
                      value={apiHash}
                      onChange={(e) => {
                        clearAuthError()
                        setApiHash(e.target.value)
                      }}
                      disabled={authBusy}
                      required
                    />
                  </div>
                </CardContent>

                <CardFooter className="mt-2 justify-between gap-3 border-t">
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <ShieldCheckIcon className="size-4 text-primary" />
                    Direct MTProto encryption via grammers
                  </span>
                  <Button
                    type="submit"
                    isDisabled={authBusy || authPhase === "connecting"}
                  >
                    {authBusy || authPhase === "connecting" ? (
                      <>
                        <SpinnerIcon className="animate-spin" />
                        Requesting code...
                      </>
                    ) : (
                      "Send Login Code"
                    )}
                  </Button>
                </CardFooter>
              </form>
            </Card>

            <Accordion defaultExpandedKeys={["api-guide"]}>
              <AccordionItem id="api-guide">
                <AccordionTrigger>
                  How to get your Telegram API ID &amp; API Hash
                </AccordionTrigger>
                <AccordionContent className="flex flex-col gap-3 text-sm text-muted-foreground">
                  <ol className="list-inside list-decimal space-y-1.5">
                    <li>
                      Open{" "}
                      <span className="font-medium text-foreground">
                        my.telegram.org/auth
                      </span>{" "}
                      using the button below and sign in with your Telegram
                      phone number and confirmation code.
                    </li>
                    <li>
                      Select{" "}
                      <span className="font-medium text-foreground">
                        API development tools
                      </span>
                      .
                    </li>
                    <li>
                      Fill in any App title and Short name (for example{" "}
                      <code className="rounded bg-muted px-1.5 py-0.5 text-xs text-foreground">
                        telegram-mega
                      </code>
                      ), choose Desktop as platform, and submit.
                    </li>
                    <li>
                      Copy{" "}
                      <span className="font-medium text-foreground">
                        App api_id
                      </span>{" "}
                      and{" "}
                      <span className="font-medium text-foreground">
                        App api_hash
                      </span>{" "}
                      into the form above.
                    </li>
                  </ol>
                  <div className="pt-1">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onPress={handleOpenPortal}
                    >
                      <ArrowSquareOutIcon />
                      Open my.telegram.org
                    </Button>
                  </div>
                </AccordionContent>
              </AccordionItem>
            </Accordion>
          </motion.div>
        ) : null}

        {authPhase === "awaiting_code" ? (
          <motion.div
            key="step-code"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.22 }}
          >
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <CheckCircleIcon className="size-4 text-primary" />
                  Enter Verification Code
                </CardTitle>
                <CardDescription>
                  Telegram sent a login code to{" "}
                  <span className="font-medium text-foreground">
                    {phoneValue ||
                      credentials?.phone ||
                      "your Telegram account"}
                  </span>{" "}
                  inside your active Telegram app or via SMS.
                </CardDescription>
              </CardHeader>

              <form onSubmit={handleVerifyCode}>
                <CardContent className="flex flex-col items-center gap-4 py-2">
                  <InputOTP
                    maxLength={6}
                    value={code}
                    onChange={(nextValue) => {
                      clearAuthError()
                      setCode(nextValue)
                    }}
                    disabled={authBusy}
                    autoFocus
                  >
                    <InputOTPGroup>
                      <InputOTPSlot index={0} />
                      <InputOTPSlot index={1} />
                      <InputOTPSlot index={2} />
                      <InputOTPSlot index={3} />
                      <InputOTPSlot index={4} />
                      <InputOTPSlot index={5} />
                    </InputOTPGroup>
                  </InputOTP>
                  <p className="text-xs text-muted-foreground">
                    Most Telegram login codes are 5 digits; leave the 6th slot
                    blank if yours is 5 digits.
                  </p>
                </CardContent>

                <CardFooter className="mt-2 justify-between gap-2 border-t">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    isDisabled={authBusy}
                    onPress={handleResetToApi}
                  >
                    <ArrowLeftIcon />
                    Change phone / API
                  </Button>
                  <Button
                    type="submit"
                    isDisabled={authBusy || code.trim().length < 4}
                  >
                    {authBusy ? (
                      <>
                        <SpinnerIcon className="animate-spin" />
                        Verifying...
                      </>
                    ) : (
                      "Verify Code"
                    )}
                  </Button>
                </CardFooter>
              </form>
            </Card>
          </motion.div>
        ) : null}

        {authPhase === "awaiting_password" ? (
          <motion.div
            key="step-password"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.22 }}
          >
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <LockKeyIcon className="size-4 text-primary" />
                  Two-Step Verification Password
                </CardTitle>
                <CardDescription>
                  Your Telegram account is protected by a 2FA cloud password.
                  {twoFaHint ? ` Password hint: "${twoFaHint}"` : ""}
                </CardDescription>
              </CardHeader>

              <form onSubmit={handleVerifyPassword}>
                <CardContent className="flex flex-col gap-3">
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="telegram-2fa-password">
                      Cloud Password
                    </Label>
                    <Input
                      id="telegram-2fa-password"
                      type="password"
                      placeholder="Enter your 2FA password"
                      value={password}
                      onChange={(e) => {
                        clearAuthError()
                        setPassword(e.target.value)
                      }}
                      disabled={authBusy}
                      autoFocus
                      required
                    />
                  </div>
                </CardContent>

                <CardFooter className="mt-2 justify-between gap-2 border-t">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    isDisabled={authBusy}
                    onPress={handleResetToApi}
                  >
                    <ArrowLeftIcon />
                    Start over
                  </Button>
                  <Button type="submit" isDisabled={authBusy || !password}>
                    {authBusy ? (
                      <>
                        <SpinnerIcon className="animate-spin" />
                        Checking password...
                      </>
                    ) : (
                      "Unlock Cloud Drive"
                    )}
                  </Button>
                </CardFooter>
              </form>
            </Card>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  )
}
