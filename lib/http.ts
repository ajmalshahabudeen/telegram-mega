import axios from "axios"
import { isTauri } from "@tauri-apps/api/core"

/**
 * Shared Axios client for rare client-side HTTP requests (e.g. network
 * reachability checks in Settings). In Tauri builds, routes through
 * `@tauri-apps/plugin-http` when requested so CORS is avoided.
 */
export const httpClient = axios.create({
  timeout: 8000,
})

export interface EndpointCheckResult {
  url: string
  ok: boolean
  status: number | null
  latencyMs: number
  transport: "tauri-http" | "axios"
  error?: string
}

export async function checkTelegramPortalStatus(): Promise<EndpointCheckResult> {
  const url = "https://my.telegram.org/"
  const started = performance.now()

  if (isTauri()) {
    try {
      const { fetch: tauriFetch } = await import("@tauri-apps/plugin-http")
      const res = await tauriFetch(url, {
        method: "HEAD",
        connectTimeout: 6000,
      })
      return {
        url,
        ok: res.ok || res.status < 500,
        status: res.status,
        latencyMs: Math.round(performance.now() - started),
        transport: "tauri-http",
      }
    } catch (err) {
      return {
        url,
        ok: false,
        status: null,
        latencyMs: Math.round(performance.now() - started),
        transport: "tauri-http",
        error: err instanceof Error ? err.message : String(err),
      }
    }
  }

  try {
    const res = await httpClient.head(url)
    return {
      url,
      ok: res.status < 500,
      status: res.status,
      latencyMs: Math.round(performance.now() - started),
      transport: "axios",
    }
  } catch (err) {
    return {
      url,
      ok: false,
      status: null,
      latencyMs: Math.round(performance.now() - started),
      transport: "axios",
      error: err instanceof Error ? err.message : String(err),
    }
  }
}
