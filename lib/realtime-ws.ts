import { isTauri } from "@tauri-apps/api/core"
import type WebSocketClient from "@tauri-apps/plugin-websocket"

import type { WsEvent } from "@/lib/types"

type WsHandlers = {
  onEvent: (event: WsEvent) => void
  onStatusChange: (connected: boolean) => void
}

/**
 * Connects to the Rust tokio-tungstenite WebSocket server using
 * `@tauri-apps/plugin-websocket` and streams real-time events.
 */
export function connectRealtimeWs(
  url: string,
  handlers: WsHandlers
): () => void {
  if (!url || !isTauri()) {
    handlers.onStatusChange(false)
    return () => {}
  }

  let disposed = false
  let activeSocket: WebSocketClient | null = null
  let unlisten: (() => void) | undefined
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined

  const connect = async () => {
    if (disposed) {
      return
    }
    try {
      const { default: WebSocket } =
        await import("@tauri-apps/plugin-websocket")
      const ws = await WebSocket.connect(url)
      if (disposed) {
        await ws.disconnect()
        return
      }

      activeSocket = ws
      handlers.onStatusChange(true)

      unlisten = ws.addListener((msg) => {
        if (msg.type === "Text" && typeof msg.data === "string") {
          try {
            const parsed = JSON.parse(msg.data) as WsEvent
            handlers.onEvent(parsed)
          } catch {
            // Ignore malformed JSON frames.
          }
        } else if (msg.type === "Close") {
          handlers.onStatusChange(false)
          if (!disposed) {
            reconnectTimer = setTimeout(() => {
              void connect()
            }, 1500)
          }
        }
      })
    } catch {
      handlers.onStatusChange(false)
      if (!disposed) {
        reconnectTimer = setTimeout(() => {
          void connect()
        }, 1500)
      }
    }
  }

  void connect()

  return () => {
    disposed = true
    if (reconnectTimer) {
      clearTimeout(reconnectTimer)
    }
    unlisten?.()
    if (activeSocket) {
      void activeSocket.disconnect()
    }
    handlers.onStatusChange(false)
  }
}
