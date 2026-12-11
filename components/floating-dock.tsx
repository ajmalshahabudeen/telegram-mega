"use client"

import { useSyncExternalStore } from "react"
import { motion } from "motion/react"
import { useTheme } from "next-themes"
import {
  ClockCounterClockwiseIcon,
  DownloadSimpleIcon,
  GearSixIcon,
  MoonIcon,
  SunIcon,
  UploadSimpleIcon,
} from "@phosphor-icons/react"

import { PluginLauncherMenu } from "@/components/plugins/plugin-launcher-menu"
import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import { Tooltip, TooltipTrigger } from "@/components/ui/tooltip"
import type { AppTab } from "@/lib/types"
import { cn } from "@/lib/utils"
import { useAppStore } from "@/stores/app-store"

const emptySubscribe = () => () => {}

const NAV_ITEMS: {
  id: AppTab
  label: string
  icon: typeof UploadSimpleIcon
}[] = [
  { id: "upload", label: "Upload", icon: UploadSimpleIcon },
  { id: "download", label: "Download", icon: DownloadSimpleIcon },
  { id: "history", label: "History", icon: ClockCounterClockwiseIcon },
]

export function FloatingDock() {
  const activeTab = useAppStore((s) => s.activeTab)
  const activeViewPluginId = useAppStore((s) => s.activeViewPluginId)
  const setActiveTab = useAppStore((s) => s.setActiveTab)
  const pluginsEnabled = useAppStore((s) => s.settings?.pluginsEnabled ?? false)
  const { resolvedTheme, setTheme } = useTheme()
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  )

  const isDark = mounted && resolvedTheme === "dark"

  const toggleTheme = () => {
    setTheme(isDark ? "light" : "dark")
  }

  return (
    <motion.nav
      aria-label="Primary dock"
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 360, damping: 28 }}
      className="fixed bottom-5 left-1/2 z-40 flex -translate-x-1/2 items-center gap-1 rounded-full border border-border bg-card/95 p-1.5 shadow-lg backdrop-blur-md"
    >
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon
        const isActive = !activeViewPluginId && activeTab === item.id

        return (
          <TooltipTrigger key={item.id}>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={item.label}
              aria-current={isActive ? "page" : undefined}
              onPress={() => setActiveTab(item.id)}
              className={cn(
                "relative h-10 rounded-full px-4 transition-colors",
                isActive
                  ? "text-primary-foreground hover:bg-transparent hover:text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {isActive ? (
                <motion.span
                  layoutId="floating-dock-pill"
                  transition={{ type: "spring", stiffness: 420, damping: 32 }}
                  className="absolute inset-0 -z-10 rounded-full bg-primary"
                />
              ) : null}
              <Icon weight={isActive ? "fill" : "regular"} />
              <span className="hidden sm:inline">{item.label}</span>
            </Button>
            <Tooltip>{item.label}</Tooltip>
          </TooltipTrigger>
        )
      })}

      <Separator
        orientation="vertical"
        className="mx-1 h-5 aria-[orientation=vertical]:!self-center"
      />

      <TooltipTrigger>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Toggle theme"
          onPress={toggleTheme}
          className="size-10 rounded-full text-muted-foreground hover:text-foreground"
        >
          {isDark ? <SunIcon /> : <MoonIcon />}
        </Button>
        <Tooltip>
          {isDark ? "Switch to light theme" : "Switch to dark theme"}
        </Tooltip>
      </TooltipTrigger>

      {pluginsEnabled ? <PluginLauncherMenu /> : null}

      <TooltipTrigger>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label="Settings"
          aria-current={
            !activeViewPluginId && activeTab === "settings" ? "page" : undefined
          }
          onPress={() => setActiveTab("settings")}
          className={cn(
            "relative h-10 rounded-full px-4 transition-colors",
            !activeViewPluginId && activeTab === "settings"
              ? "text-primary-foreground hover:bg-transparent hover:text-primary-foreground"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          {!activeViewPluginId && activeTab === "settings" ? (
            <motion.span
              layoutId="floating-dock-pill"
              transition={{ type: "spring", stiffness: 420, damping: 32 }}
              className="absolute inset-0 -z-10 rounded-full bg-primary"
            />
          ) : null}
          <GearSixIcon
            weight={
              !activeViewPluginId && activeTab === "settings"
                ? "fill"
                : "regular"
            }
          />
          <span className="hidden sm:inline">Settings</span>
        </Button>
        <Tooltip>Settings</Tooltip>
      </TooltipTrigger>
    </motion.nav>
  )
}
