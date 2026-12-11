import type { AppSettings, DialogSummary } from "@/lib/types"

/**
 * Ensures Saved Messages and any persisted default destination chat remain
 * selectable even if Telegram dialogs have not yet been refreshed.
 */
export function resolveDialogOptions(
  dialogs: DialogSummary[],
  settings: AppSettings | null
): DialogSummary[] {
  const list: DialogSummary[] =
    dialogs.length > 0
      ? [...dialogs]
      : [
          {
            peerId: 0,
            title: "Saved Messages",
            kind: "saved",
            username: null,
          },
        ]

  if (
    settings &&
    settings.targetPeerId !== 0 &&
    !list.some((d) => d.peerId === settings.targetPeerId)
  ) {
    list.push({
      peerId: settings.targetPeerId,
      title: settings.targetPeerTitle || `Chat ${settings.targetPeerId}`,
      kind: "saved_default",
      username: null,
    })
  }

  return list
}
