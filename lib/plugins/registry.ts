import { archiveLedgerInspectorPlugin } from "@/lib/plugins/builtin/archive-ledger-inspector"
import { huggingFacePlugin } from "@/lib/plugins/builtin/hugging-face"
import { storageInsightsPlugin } from "@/lib/plugins/builtin/storage-insights"
import { getPluginCategoryMeta } from "@/lib/plugins/categories"
import type {
  PluginCategoryGroup,
  PluginContext,
  PluginDefinition,
} from "@/lib/plugins/types"

/**
 * Central plugin registry.
 *
 * To register a new plugin in the future:
 * 1. Create a module implementing `PluginDefinition` (e.g. under `lib/plugins/builtin/`).
 * 2. Import and append it to `PLUGIN_REGISTRY` below.
 */
export const PLUGIN_REGISTRY: readonly PluginDefinition[] = [
  huggingFacePlugin,
  storageInsightsPlugin,
  archiveLedgerInspectorPlugin,
]

const PLUGIN_INDEX = new Map<string, PluginDefinition>()
for (const plugin of PLUGIN_REGISTRY) {
  if (PLUGIN_INDEX.has(plugin.id)) {
    throw new Error(`Duplicate plugin id registered: "${plugin.id}"`)
  }
  PLUGIN_INDEX.set(plugin.id, plugin)
}

export function getAllPlugins(): readonly PluginDefinition[] {
  return PLUGIN_REGISTRY
}

export function getPluginById(
  id: string | null | undefined
): PluginDefinition | undefined {
  if (!id) {
    return undefined
  }
  return PLUGIN_INDEX.get(id)
}

export function isPluginEnabled(
  pluginId: string,
  disabledPluginIds: readonly string[] = []
): boolean {
  return !disabledPluginIds.includes(pluginId)
}

export function getAvailablePlugins(
  disabledPluginIds: readonly string[] = []
): PluginDefinition[] {
  if (disabledPluginIds.length === 0) {
    return [...PLUGIN_REGISTRY]
  }
  const disabledSet = new Set(disabledPluginIds)
  return PLUGIN_REGISTRY.filter((plugin) => !disabledSet.has(plugin.id))
}

export function groupPluginsByCategory(
  plugins: readonly PluginDefinition[]
): PluginCategoryGroup[] {
  const grouped = new Map<string, PluginDefinition[]>()
  for (const plugin of plugins) {
    const list = grouped.get(plugin.category)
    if (list) {
      list.push(plugin)
    } else {
      grouped.set(plugin.category, [plugin])
    }
  }

  return Array.from(grouped.entries())
    .map(([category, items]) => {
      const meta = getPluginCategoryMeta(category)
      return {
        category,
        label: meta.label,
        order: meta.order,
        plugins: items,
      }
    })
    .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label))
    .map(({ category, label, plugins: groupedPlugins }) => ({
      category,
      label,
      plugins: groupedPlugins,
    }))
}

export async function executePlugin(
  plugin: PluginDefinition,
  context: PluginContext
): Promise<void> {
  if (plugin.kind === "dialog") {
    context.openDialog(plugin.id)
    return
  }
  if (plugin.kind === "view") {
    context.openView(plugin.id)
    return
  }
  await plugin.run(context)
}
