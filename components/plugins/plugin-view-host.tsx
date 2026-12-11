"use client"

import { getPluginById, isPluginEnabled } from "@/lib/plugins"
import { useAppStore } from "@/stores/app-store"

export function PluginViewHost() {
  const settings = useAppStore((s) => s.settings)
  const activeViewPluginId = useAppStore((s) => s.activeViewPluginId)
  const setActiveViewPluginId = useAppStore((s) => s.setActiveViewPluginId)
  const setActiveTab = useAppStore((s) => s.setActiveTab)

  const plugin = getPluginById(activeViewPluginId)
  const isEnabled =
    Boolean(settings?.pluginsEnabled) &&
    Boolean(plugin) &&
    plugin?.kind === "view" &&
    isPluginEnabled(plugin.id, settings?.disabledPluginIds)

  if (!isEnabled || plugin?.kind !== "view") {
    return null
  }

  const ViewComponent = plugin.View

  return (
    <ViewComponent
      onClose={() => setActiveViewPluginId(null)}
      navigateToTab={(tab) => {
        setActiveViewPluginId(null)
        setActiveTab(tab)
      }}
    />
  )
}
