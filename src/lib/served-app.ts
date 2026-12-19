/**
 * `underleaf open <file>` serves the editor from a loopback server (crates/underleaf-mcp/src/editor_server.rs)
 * for any browser, such as the one built into an agent's app. Its page carries
 * `__UNDERLEAF_LOCAL__.served`; this gives that page the part of `window.__UNDERLEAF_APP__` the editor
 * uses (open, save, history, uploads, Markdown paste, PDFs), sent to the engine over HTTP instead of
 * the desktop app's pipe, so the editor runs exactly as in the app. Changes to the file made outside
 * (an agent, git) arrive by asking the server for events in a loop.
 *
 * It must run before anything reads `desktopApp()`: `main.tsx` imports `served-app-install.ts` first.
 */
import type { DesktopApp } from "@/lib/desktop-app"

export interface ServedMarker {
  key: string
  version?: string
  /** The server's last event number when it sent the page: later changes to the file are for it. */
  events?: number
  /** The open document session that can receive this page's selection. */
  editorSessionId?: string
}

type Listener = (payload: unknown) => void

/** How long to wait before asking again after the server did not answer. */
const RETRY_MS = 1000

export function servedMarker(): ServedMarker | undefined {
  if (typeof window === "undefined") return undefined
  const served = (window.__UNDERLEAF_LOCAL__ as { served?: unknown } | undefined)?.served
  return typeof served === "object" && served !== null && typeof (served as ServedMarker).key === "string" ? served as ServedMarker : undefined
}

function toBase64(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes)
  let binary = ""
  for (let i = 0; i < view.length; i += 0x8000) binary += String.fromCharCode(...view.subarray(i, i + 0x8000))
  return btoa(binary)
}

/** The bridge for a served page; `fetchImpl` is for tests. */
export function createServedApp(marker: ServedMarker, fetchImpl: typeof fetch = (...args) => fetch(...args)): DesktopApp & { served: true } {
  const call = async <T = unknown>(cmd: string, args: Record<string, unknown> = {}, keepalive?: boolean): Promise<T> => {
    let response: Response
    try {
      response = await fetchImpl(`/api/call/${cmd}`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-underleaf-key": marker.key },
        body: JSON.stringify(args),
        keepalive,
      })
    } catch {
      throw new Error("The editor's server isn't answering. Start `underleaf open` again on the same port and this page carries on.")
    }
    if (!response.ok) throw new Error(response.status === 403 ? "This page's key no longer works: open the address `underleaf open` printed, after copying anything you typed here." : `The editor's server answered ${response.status}.`)
    const answer = await response.json() as { ok?: unknown; err?: unknown }
    if ("err" in answer) throw answer.err
    return answer.ok as T
  }

  const listeners = new Map<string, Set<Listener>>()
  let polling = false
  const poll = async () => {
    if (polling) return
    polling = true
    let after: number | null = typeof marker.events === "number" ? marker.events : null
    while ([...listeners.values()].some((set) => set.size > 0)) {
      try {
        const response = await fetchImpl(`/api/events${after === null ? "" : `?after=${after}`}`, { headers: { "x-underleaf-key": marker.key } })
        if (!response.ok) throw new Error(String(response.status))
        const answer = await response.json() as { next: number; events: Array<{ name: string; payload: unknown }> }
        after = answer.next
        for (const event of answer.events) listeners.get(event.name)?.forEach((listener) => listener(event.payload))
      } catch {
        // The server stopped or the computer slept: try again in a moment.
        await new Promise((resolve) => setTimeout(resolve, RETRY_MS))
      }
    }
    polling = false
  }
  const listen = (name: string, listener: Listener): (() => void) => {
    if (!listeners.has(name)) listeners.set(name, new Set())
    listeners.get(name)!.add(listener)
    void poll()
    return () => { listeners.get(name)?.delete(listener) }
  }

  const pageId = marker.editorSessionId ? crypto.randomUUID() : undefined
  let selectionSequence = 0
  return {
    version: 4,
    appVersion: marker.version,
    served: true,
    editor: {
      open: (path) => call("editor_open", { path }),
      save: (path, state, baseDigest) => call("editor_save", { path, state, baseDigest }),
      saveDelta: (path, delta, baseDigest) => call("editor_save_delta", { path, delta, baseDigest }),
      close: (path) => call("editor_close", { path }),
      setSelection: pageId ? (path, selection) => call("editor_set_selection", {
        path, sessionId: marker.editorSessionId, pageId, sequence: ++selectionSequence, selection,
      }, selection === null) : undefined,
      versions: (path, before, limit) => call("editor_versions", { path, before, limit }),
      version: (path, version) => call("editor_version", { path, version }),
      compareVersion: (path, version, currentContent) => call("editor_compare_version", { path, version, currentContent }),
      checkpoint: (path, label) => call("editor_checkpoint", { path, label }),
      // The Agent panel is not offered here (the agent is the one that opened the page), so it has no chats.
      chats: () => Promise.resolve(null),
      saveChats: () => Promise.resolve(),
      upload: (path, key, contentType, bytes) => call("editor_upload", { path, key, contentType, bytes: toBase64(bytes) }),
      onChanged: (listener) => listen("editor-changed", listener as Listener),
    },
    markdown: {
      parsePaste: (request) => call("markdown_parse_paste", { request }),
    },
    pdf: {
      render: (request) => call("pdf_render", { request }),
      save: (token) => {
        // The browser downloads it, as any site's file.
        const anchor = document.createElement("a")
        anchor.href = `/api/pdf/${encodeURIComponent(token)}`
        anchor.download = ""
        document.body.append(anchor)
        anchor.click()
        anchor.remove()
        return Promise.resolve(true)
      },
    },
  }
}

export function installServedApp(): void {
  const marker = servedMarker()
  if (!marker) return
  ;(window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__ = createServedApp(marker)
}
