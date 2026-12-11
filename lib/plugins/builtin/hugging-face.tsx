"use client"

import { CubeIcon } from "@phosphor-icons/react"

import { HuggingFacePluginView } from "@/components/plugins/hugging-face/hugging-face-plugin-view"
import type { ViewPluginDefinition } from "@/lib/plugins/types"

export const huggingFacePlugin: ViewPluginDefinition = {
  id: "hugging-face",
  name: "Hugging Face",
  shortDescription: "Download HF repos to disk & bridge to Telegram",
  description:
    "Scans Hugging Face repositories, calculates disk space, streams downloads via hf CLI directly to Telegram, and clears local files & caches.",
  version: "1.0.0",
  category: "transfer",
  icon: CubeIcon,
  badge: "CLI",
  kind: "view",
  View: HuggingFacePluginView,
}
