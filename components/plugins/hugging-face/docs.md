# components/plugins/hugging-face Documentation

This folder implements the Hugging Face -> Telegram Bridge plugin UI strictly with shadcn/ui components and `motion/react` animations.

## Files

- `hugging-face-plugin-view.tsx`: Root plugin workspace view (`HuggingFacePluginView`) bootstrapping SQLite token & queue state, showing `HfTokenSetup` when unconfigured, rendering the floating top-right `Downloading` and `Manage` side pills, and animating between the middle repo scanner, downloading queue, and management views. Created for the Hugging Face plugin.
- `hf-token-setup.tsx`: Onboarding screen (`HfTokenSetup`) with step-by-step token retrieval instructions, `@tauri-apps/plugin-opener` browser launch button (`https://huggingface.co/settings/tokens`), SQLite verification/save flow, and optional public-repo skip. Created for Hugging Face authentication setup.
- `hf-repo-wizard.tsx`: Middle-screen repository scanner & planner (`HfRepoWizard`) parsing Hugging Face links, scanning repository file trees, offering Whole Repo vs searchable Single/Selected Files selection inside shadcn `ScrollArea`, prompting for local staging folder + Telegram destination chat, calculating OS disk free space vs peak storage, and choosing between Save Storage (1-by-1 temp SQLite queue + upload + immediate delete) and Normal download modes. Created for Hugging Face repo planning.
- `hf-downloading-panel.tsx`: Real-time queue and transfer panel (`HfDownloadingPanel`) listening to WebSocket `hf_job_updated` and `hf_job_progress` events, displaying live speed (`formatSpeed`), downloaded percentage (`progress`), active stages, auto-retry counts, temp queue item statuses inside shadcn `ScrollArea` containers, and Cancel / Resume-Retry / Delete actions. Created for monitoring Hugging Face pipelines.
- `hf-manage-panel.tsx`: Management & diagnostics panel (`HfManagePanel`) for updating/clearing the Hugging Face token, checking `hf` CLI & `@tauri-apps/plugin-shell` status, relaunching the app via Tauri process controls, inspecting `hf cache` inside `ScrollArea`, and clearing downloads, temp DB queue rows, and HF caches. Created for Hugging Face lifecycle management.
