import type { ComponentType } from "react"

import type { AppTab } from "@/lib/types"

export type PluginCategory =
  "analytics" | "storage" | "transfer" | "tools" | "diagnostics" | (string & {})

export interface PluginIconProps {
  className?: string
  weight?: "thin" | "light" | "regular" | "bold" | "fill" | "duotone"
}

export interface PluginContext {
  openDialog: (pluginId: string) => void
  openView: (pluginId: string) => void
  closeDialog: () => void
  closeView: () => void
  navigateToTab: (tab: AppTab) => void
}

export interface PluginPanelProps {
  onClose: () => void
  navigateToTab: (tab: AppTab) => void
}

interface PluginBaseDefinition {
  /** Unique stable identifier persisted in SQLite `disabledPluginIds`. */
  id: string
  /** Display title rendered in the dock dropdown and Settings plugin list. */
  name: string
  /** Concise single-line subtitle displayed inside the dock dropdown. */
  shortDescription: string
  /** Full description displayed in Settings and inside plugin dialogs. */
  description: string
  /** Semantic version string for display and compatibility tracking. */
  version: string
  /** Category key used for automatic grouping and ordering in menus. */
  category: PluginCategory
  /** Phosphor or custom icon component for menus, Settings, and dialogs. */
  icon: ComponentType<PluginIconProps>
  /** Optional short badge label shown alongside the plugin item. */
  badge?: string
  /** Optional keyboard hint rendered in the dropdown menu. */
  shortcut?: string
}

export interface DialogPluginDefinition extends PluginBaseDefinition {
  kind: "dialog"
  /** Panel component mounted inside the shared PluginDialogHost modal. */
  Panel: ComponentType<PluginPanelProps>
  /** Optional max-width Tailwind class override for the dialog container. */
  dialogClassName?: string
}

export interface ViewPluginDefinition extends PluginBaseDefinition {
  kind: "view"
  /** Full workspace view mounted inside CloudDriveApp when active. */
  View: ComponentType<PluginPanelProps>
}

export interface ActionPluginDefinition extends PluginBaseDefinition {
  kind: "action"
  /** Action invoked directly when selected from the dock dropdown menu. */
  run: (context: PluginContext) => void | Promise<void>
}

export type PluginDefinition =
  DialogPluginDefinition | ViewPluginDefinition | ActionPluginDefinition

export interface PluginCategoryMeta {
  label: string
  order: number
}

export interface PluginCategoryGroup {
  category: PluginCategory
  label: string
  plugins: PluginDefinition[]
}
