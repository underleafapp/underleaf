import type { WebMCPModelContext } from "./browser-adapter"

type DocumentWithModelContext = Document & { modelContext?: Partial<WebMCPModelContext> }

/** Keep capability detection independent of the optional tool implementation. */
export function getTopLevelModelContext(
  pageDocument: DocumentWithModelContext | undefined = typeof document === "undefined" ? undefined : document,
  pageWindow: Window | undefined = typeof window === "undefined" ? undefined : window,
): WebMCPModelContext | null {
  if (!pageDocument || !pageWindow || pageWindow.top !== pageWindow) return null
  const modelContext = pageDocument.modelContext
  if (typeof modelContext?.registerTool !== "function") return null
  return modelContext as WebMCPModelContext
}

/** The local companion also works in ordinary browsers without WebMCP. */
export function canUseLocalAgentConnection(): boolean {
  return getDirectAgentConnectionUrl() !== null
}

export function getDirectAgentConnectionUrl(): string | null {
  if (typeof window === "undefined" || window.top !== window) return null
  const configured = import.meta.env.VITE_UNDERLEAF_AGENT_BRIDGE_URL as string | undefined
  if (configured) {
    try {
      const url = new URL(configured)
      if (!["localhost", "127.0.0.1"].includes(url.hostname) || (url.port && url.port !== "17643")
        || url.username || url.password || url.search || url.hash
        || !["ws:", "wss:"].includes(url.protocol)
        || (window.location.protocol === "https:" && url.protocol !== "wss:")) return null
      return configured
    } catch { return null }
  }
  return ["localhost", "127.0.0.1"].includes(window.location.hostname) && window.location.protocol === "http:"
    ? "ws://127.0.0.1:17643/" : null
}
