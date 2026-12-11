"use client"

import { useState } from "react"
import { PuzzlePieceIcon } from "@phosphor-icons/react"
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
import { Switch } from "@/components/ui/switch"
import {
  executePlugin,
  getAllPlugins,
  getAvailablePlugins,
  getPluginCategoryMeta,
  isPluginEnabled,
  type PluginDefinition,
} from "@/lib/plugins"
import { cn } from "@/lib/utils"
import { useAppStore } from "@/stores/app-store"

export function PluginsSettingsCard() {
  const settings = useAppStore((s) => s.settings)
  const setPluginsEnabled = useAppStore((s) => s.setPluginsEnabled)
  const togglePluginEnabled = useAppStore((s) => s.togglePluginEnabled)
  const setActivePluginId = useAppStore((s) => s.setActivePluginId)
  const setActiveViewPluginId = useAppStore((s) => s.setActiveViewPluginId)
  const setActiveTab = useAppStore((s) => s.setActiveTab)

  const [busyKey, setBusyKey] = useState<string | null>(null)

  const pluginsEnabled = settings?.pluginsEnabled ?? false
  const disabledPluginIds = settings?.disabledPluginIds ?? []
  const allPlugins = getAllPlugins()
  const availableCount = getAvailablePlugins(disabledPluginIds).length

  const handleToggleMaster = async (enabled: boolean) => {
    setBusyKey("master")
    try {
      await setPluginsEnabled(enabled)
      toast.success(
        enabled
          ? "Plugins enabled. Look for the plugin icon in the dock."
          : "Plugins disabled."
      )
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to update plugin setting."
      )
    } finally {
      setBusyKey(null)
    }
  }

  const handleTogglePlugin = async (
    plugin: PluginDefinition,
    enabled: boolean
  ) => {
    setBusyKey(plugin.id)
    try {
      await togglePluginEnabled(plugin.id, enabled)
      toast.success(
        enabled
          ? `${plugin.name} enabled.`
          : `${plugin.name} hidden from the dock menu.`
      )
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : `Failed to update ${plugin.name}.`
      )
    } finally {
      setBusyKey(null)
    }
  }

  const handleLaunchPlugin = async (plugin: PluginDefinition) => {
    try {
      await executePlugin(plugin, {
        openDialog: (id) => setActivePluginId(id),
        openView: (id) => setActiveViewPluginId(id),
        closeDialog: () => setActivePluginId(null),
        closeView: () => setActiveViewPluginId(null),
        navigateToTab: (tab) => setActiveTab(tab),
      })
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : `Failed to launch ${plugin.name}.`
      )
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2">
              <PuzzlePieceIcon className="size-4 text-primary" />
              Plugins
            </CardTitle>
            <CardDescription>
              Enable modular plugins to display the plugin launcher in the dock
              and manage which registered plugins appear in its menu.
            </CardDescription>
          </div>
          <Badge variant={pluginsEnabled ? "secondary" : "outline"}>
            {pluginsEnabled
              ? `Enabled • ${availableCount}/${allPlugins.length} active`
              : "Disabled"}
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        <div className="flex items-center justify-between rounded-2xl border bg-muted/30 px-4 py-3">
          <div className="pr-4">
            <p className="text-sm font-medium">Enable Plugins in Dock</p>
            <p className="text-xs text-muted-foreground">
              Shows the plugin icon inside the bottom dock. Clicking it opens a
              dropdown list of enabled plugins.
            </p>
          </div>
          <Switch
            aria-label="Enable plugins in dock"
            isSelected={pluginsEnabled}
            isDisabled={busyKey === "master"}
            onChange={(selected) => void handleToggleMaster(selected)}
          />
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-muted-foreground">
              Registered Plugins ({allPlugins.length})
            </p>
            {!pluginsEnabled ? (
              <span className="text-xs text-muted-foreground">
                Turn on &ldquo;Enable Plugins in Dock&rdquo; above to use
              </span>
            ) : null}
          </div>

          {allPlugins.length === 0 ? (
            <Empty className="border bg-muted/20 py-8">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <PuzzlePieceIcon />
                </EmptyMedia>
                <EmptyTitle>No plugins registered</EmptyTitle>
                <EmptyDescription>
                  Add plugin definitions to the registry to make them available
                  here and in the dock menu.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="flex flex-col gap-2">
              {allPlugins.map((plugin) => {
                const Icon = plugin.icon
                const enabled = isPluginEnabled(plugin.id, disabledPluginIds)
                const categoryMeta = getPluginCategoryMeta(plugin.category)
                const isInteractive = pluginsEnabled && enabled

                return (
                  <div
                    key={plugin.id}
                    className={cn(
                      "flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-muted/20 px-4 py-3 transition-opacity",
                      !pluginsEnabled && "opacity-70"
                    )}
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl border bg-background">
                        <Icon className="size-4 text-primary" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-medium">
                            {plugin.name}
                          </span>
                          <Badge variant="outline">{categoryMeta.label}</Badge>
                          <Badge variant="secondary">v{plugin.version}</Badge>
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {plugin.description}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-3">
                      {isInteractive ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onPress={() => void handleLaunchPlugin(plugin)}
                        >
                          Open
                        </Button>
                      ) : null}
                      <Switch
                        aria-label={`Enable ${plugin.name}`}
                        size="sm"
                        isSelected={enabled}
                        isDisabled={!pluginsEnabled || busyKey === plugin.id}
                        onChange={(selected) =>
                          void handleTogglePlugin(plugin, selected)
                        }
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
