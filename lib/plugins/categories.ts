import type { PluginCategory, PluginCategoryMeta } from "@/lib/plugins/types"

const BUILTIN_CATEGORY_META: Record<string, PluginCategoryMeta> = {
  analytics: { label: "Analytics", order: 10 },
  storage: { label: "Storage", order: 20 },
  transfer: { label: "Transfers", order: 30 },
  tools: { label: "Tools & Export", order: 40 },
  diagnostics: { label: "Diagnostics", order: 50 },
}

export function getPluginCategoryMeta(
  category: PluginCategory
): PluginCategoryMeta {
  const known = BUILTIN_CATEGORY_META[category]
  if (known) {
    return known
  }

  const formatted = category
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase())

  return {
    label: formatted || "Other",
    order: 100,
  }
}
