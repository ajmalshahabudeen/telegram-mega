"use client"

import { Badge } from "@/components/ui/badge"
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { ScrollArea } from "@/components/ui/scroll-area"
import {
  getPluginById,
  getPluginCategoryMeta,
  isPluginEnabled,
} from "@/lib/plugins"
import { useAppStore } from "@/stores/app-store"

export function PluginDialogHost() {
  const settings = useAppStore((s) => s.settings)
  const activePluginId = useAppStore((s) => s.activePluginId)
  const setActivePluginId = useAppStore((s) => s.setActivePluginId)
  const setActiveTab = useAppStore((s) => s.setActiveTab)

  const plugin = getPluginById(activePluginId)
  const isEnabled =
    Boolean(settings?.pluginsEnabled) &&
    Boolean(plugin) &&
    plugin?.kind === "dialog" &&
    isPluginEnabled(plugin.id, settings?.disabledPluginIds)

  const dialogPlugin = isEnabled && plugin?.kind === "dialog" ? plugin : null
  const Icon = dialogPlugin?.icon
  const PanelComponent = dialogPlugin?.Panel
  const categoryLabel = dialogPlugin
    ? getPluginCategoryMeta(dialogPlugin.category).label
    : null

  return (
    <Dialog
      isOpen={Boolean(dialogPlugin)}
      onOpenChange={(open) => {
        if (!open) {
          setActivePluginId(null)
        }
      }}
      className={dialogPlugin?.dialogClassName}
    >
      {dialogPlugin && PanelComponent ? (
        <>
          <DialogHeader className="pr-8">
            <div className="flex items-center gap-2.5">
              <div className="flex size-8 shrink-0 items-center justify-center rounded-xl border bg-muted/50">
                {Icon ? <Icon className="size-4 text-primary" /> : null}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <DialogTitle>{dialogPlugin.name}</DialogTitle>
                  {categoryLabel ? (
                    <Badge variant="outline">{categoryLabel}</Badge>
                  ) : null}
                  <Badge variant="secondary">v{dialogPlugin.version}</Badge>
                </div>
              </div>
            </div>
            <DialogDescription>{dialogPlugin.description}</DialogDescription>
          </DialogHeader>

          <ScrollArea className="max-h-[65vh] pr-1">
            <PanelComponent
              onClose={() => setActivePluginId(null)}
              navigateToTab={(tab) => setActiveTab(tab)}
            />
          </ScrollArea>
        </>
      ) : null}
    </Dialog>
  )
}
