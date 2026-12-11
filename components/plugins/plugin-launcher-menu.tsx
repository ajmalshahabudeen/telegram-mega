"use client"

import { Fragment, useMemo, useState } from "react"
import { PuzzlePieceIcon, SlidersHorizontalIcon } from "@phosphor-icons/react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Tooltip, TooltipTrigger } from "@/components/ui/tooltip"
import {
  executePlugin,
  getAvailablePlugins,
  getPluginById,
  groupPluginsByCategory,
  type PluginDefinition,
} from "@/lib/plugins"
import { cn } from "@/lib/utils"
import { useAppStore } from "@/stores/app-store"

const MANAGE_PLUGINS_KEY = "__manage-plugins__"
const EMPTY_PLUGINS_KEY = "__no-available-plugins__"

export function PluginLauncherMenu() {
  const settings = useAppStore((s) => s.settings)
  const activePluginId = useAppStore((s) => s.activePluginId)
  const activeViewPluginId = useAppStore((s) => s.activeViewPluginId)
  const setActivePluginId = useAppStore((s) => s.setActivePluginId)
  const setActiveViewPluginId = useAppStore((s) => s.setActiveViewPluginId)
  const setActiveTab = useAppStore((s) => s.setActiveTab)

  const [isOpen, setIsOpen] = useState(false)

  const disabledIdsKey = (settings?.disabledPluginIds ?? []).join("\0")

  const availablePlugins = useMemo(
    () => getAvailablePlugins(disabledIdsKey ? disabledIdsKey.split("\0") : []),
    [disabledIdsKey]
  )

  const pluginGroups = useMemo(
    () => groupPluginsByCategory(availablePlugins),
    [availablePlugins]
  )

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
        err instanceof Error
          ? err.message
          : `Failed to run plugin "${plugin.name}".`
      )
    }
  }

  const handleAction = (key: React.Key) => {
    const id = String(key)
    if (id === MANAGE_PLUGINS_KEY) {
      setActiveTab("settings")
      return
    }
    const plugin = getPluginById(id)
    if (plugin) {
      void handleLaunchPlugin(plugin)
    }
  }

  const isHighlighted =
    isOpen || activePluginId !== null || activeViewPluginId !== null

  return (
    <DropdownMenuTrigger isOpen={isOpen} onOpenChange={setIsOpen}>
      <TooltipTrigger isDisabled={isOpen}>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Plugins"
          className={cn(
            "size-10 rounded-full transition-colors",
            isHighlighted
              ? "bg-muted text-foreground"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <PuzzlePieceIcon weight={isHighlighted ? "fill" : "regular"} />
        </Button>
        <Tooltip>Plugins ({availablePlugins.length})</Tooltip>
      </TooltipTrigger>

      <DropdownMenu
        aria-label="Available plugins"
        placement="top end"
        offset={12}
        className="max-h-96 w-72 max-w-[calc(100vw-2rem)]"
        onAction={handleAction}
      >
        {pluginGroups.length === 0 ? (
          <DropdownMenuGroup>
            <DropdownMenuLabel>Plugins</DropdownMenuLabel>
            <DropdownMenuItem
              id={EMPTY_PLUGINS_KEY}
              textValue="No plugins enabled"
              isDisabled
            >
              <span className="text-xs text-muted-foreground">
                All registered plugins are currently disabled in Settings.
              </span>
            </DropdownMenuItem>
          </DropdownMenuGroup>
        ) : (
          pluginGroups.map((group, groupIndex) => (
            <Fragment key={group.category}>
              {groupIndex > 0 ? <DropdownMenuSeparator /> : null}
              <DropdownMenuGroup>
                <DropdownMenuLabel>{group.label}</DropdownMenuLabel>
                {group.plugins.map((plugin) => {
                  const Icon = plugin.icon
                  return (
                    <DropdownMenuItem
                      key={plugin.id}
                      id={plugin.id}
                      textValue={plugin.name}
                      className="items-start py-2.5"
                    >
                      <Icon className="mt-0.5 size-4 shrink-0 text-primary" />
                      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-medium">
                            {plugin.name}
                          </span>
                          {plugin.badge ? (
                            <span className="shrink-0 rounded-full border border-border/60 bg-muted/60 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                              {plugin.badge}
                            </span>
                          ) : null}
                        </div>
                        <span className="line-clamp-1 text-xs font-normal text-muted-foreground">
                          {plugin.shortDescription}
                        </span>
                      </div>
                      {plugin.shortcut ? (
                        <DropdownMenuShortcut>
                          {plugin.shortcut}
                        </DropdownMenuShortcut>
                      ) : null}
                    </DropdownMenuItem>
                  )
                })}
              </DropdownMenuGroup>
            </Fragment>
          ))
        )}

        <DropdownMenuSeparator />
        <DropdownMenuItem id={MANAGE_PLUGINS_KEY} textValue="Manage Plugins">
          <SlidersHorizontalIcon />
          <span>Manage Plugins in Settings</span>
        </DropdownMenuItem>
      </DropdownMenu>
    </DropdownMenuTrigger>
  )
}
