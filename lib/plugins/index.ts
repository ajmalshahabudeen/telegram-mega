export { getPluginCategoryMeta } from "@/lib/plugins/categories"
export {
  PLUGIN_REGISTRY,
  executePlugin,
  getAllPlugins,
  getAvailablePlugins,
  getPluginById,
  groupPluginsByCategory,
  isPluginEnabled,
} from "@/lib/plugins/registry"
export type {
  ActionPluginDefinition,
  DialogPluginDefinition,
  PluginCategory,
  PluginCategoryGroup,
  PluginCategoryMeta,
  PluginContext,
  PluginDefinition,
  PluginIconProps,
  PluginPanelProps,
  ViewPluginDefinition,
} from "@/lib/plugins/types"
