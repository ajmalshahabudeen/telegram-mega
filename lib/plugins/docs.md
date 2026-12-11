# lib/plugins Documentation

This folder implements the scalable, registry-driven plugin system for `telegram-mega`.

## Architecture & Files

- `types.ts`: Shared TypeScript contracts for plugins (`PluginDefinition` discriminated union of `DialogPluginDefinition`, `ViewPluginDefinition`, and `ActionPluginDefinition`, `PluginCategory`, `PluginCategoryMeta`, `PluginContext`, `PluginPanelProps`, `PluginCategoryGroup`). Created for the extensible plugins feature.
- `categories.ts`: Category metadata (`label`, display `order`) and `getPluginCategoryMeta()` fallback formatter so new categories work automatically without UI changes. Created for scalable menu grouping.
- `registry.ts`: Central `PLUGIN_REGISTRY` catalog (with duplicate-ID validation), lookup/filtering helpers (`getAllPlugins`, `getPluginById`, `isPluginEnabled`, `getAvailablePlugins`), `groupPluginsByCategory()`, and `executePlugin()` runner (supporting dialog, view, and action plugins). Created so future plugins can be added with a single entry in `PLUGIN_REGISTRY`.
- `index.ts`: Barrel re-exporting public plugin registry functions and types. Created for clean imports.
- `builtin/hugging-face.tsx`: Built-in `Hugging Face` view plugin definition (`kind: "view"`) mounting `HuggingFacePluginView` to bridge Hugging Face repositories to Telegram directly via local disk and `hf` CLI. Created for the Hugging Face plugin.
- `builtin/storage-insights.tsx`: Built-in `Storage Insights` dialog plugin analyzing indexed `cloudFiles` and `transfers` (total original vs Zstd compressed sizes, percentage saved, per-chat storage share, and largest archives). Created as the first analytics plugin.
- `builtin/archive-ledger-inspector.tsx`: Built-in `Archive Ledger Inspector` dialog plugin providing live search over indexed archives and one-click JSON manifest clipboard export. Created as a built-in tools plugin.
