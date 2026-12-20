import { connectCanvas, hostDownloadUrl, useCanvasHost } from './canvas-host'
/**
 * `underleaf open <file>` serves the editor from a loopback server (crates/underleaf-mcp/src/editor_server.rs)
 * for any browser, such as the one built into an agent's app. Its page carries
 * `__UNDERLEAF_LOCAL__.served`; this gives that page the part of `window.__UNDERLEAF_APP__` the editor
 * uses (open, save, history, uploads, Markdown paste, PDFs), sent to the engine over HTTP instead of
 * the desktop app's pipe, so the editor runs exactly as in the app. Changes to the file made outside
 * (an agent, git) arrive by asking the server for events in a loop.
 *
 * The address outlives the program serving it (crates/underleaf-mcp/src/editor_lasting.rs): when the server
 * goes away the page says so, keeps every command waiting, asks `/api/hello` until a server is back at the
 * same address with this document, reads the file again and carries on.
 *
 * It must run before anything reads `desktopApp()`: `main.tsx` imports `served-app-install.ts` first.
 */
import type { DesktopApp } from "@/lib/desktop-app"

export interface ServedMarker {
  key: string
  version?: string
  /** The server's last event number when it sent the page: later changes to the file are for it. */
  events?: number
  /** The server's own id: another one answering means the page reached a new server (after a restart). */
  instance?: string
  /** The open document session that can receive this page's selection. */
  editorSessionId?: string
}

/**
 * Whether the page's server answers. `reconnecting`: nothing answers at its address (the agent's session
 * ended, or the program is restarting); `missing`: a server answers there but does not serve this document.
 * Commands wait meanwhile and go out once it is back, so nothing typed is lost.
 */
export interface ServedConnection {
  state: "connected" | "reconnecting" | "missing"
  /** When the server stopped answering (ms since 1970), for not flashing a notice over a quick hand-over. */
  since: number
}

export interface ServedConnectionStore {
  get(): ServedConnection
  subscribe(listener: () => void): () => void
}

type Listener = (payload: unknown) => void

/** How long to wait before asking again after the server did not answer. */
const RETRY_MS = 1000
/** Asked this often for the first while after the server went away, then every `PROBE_SLOW_MS`. */
const PROBE_FAST_MS = 1000
const PROBE_FAST_FOR_MS = 20_000
const PROBE_SLOW_MS = 3000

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

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** The server did not answer (or answered as a server that has handed over, or one with another key). */
const DOWN = Symbol("down")

/** The bridge for a served page; `fetchImpl` is for tests. */
export function createServedApp(marker: ServedMarker, fetchImpl: typeof fetch = (...args) => fetch(...args)): DesktopApp & { served: true; connection: ServedConnectionStore } {
  // A site framing a bookmarked URL without the key must never receive selection text.
  let canvasOrigin: string | undefined
  if (window.parent !== window && marker.editorSessionId) {
    window.addEventListener("message", (event) => {
      if (event.source !== window.parent || event.data?.type !== "underleaf-connect"
        || event.data.key !== marker.key || event.origin === "null") return
      canvasOrigin = event.origin
      connectCanvas(event.origin, event.data.context)
      window.parent.postMessage({ type: "underleaf-ready" }, canvasOrigin)
    })
  }
  const headers = { "x-underleaf-key": marker.key }
  let connection: ServedConnection = { state: "connected", since: 0 }
  const watchers = new Set<() => void>()
  const setConnection = (next: ServedConnection) => {
    if (next.state === connection.state) return
    connection = next
    watchers.forEach((watcher) => watcher())
  }
  let instance = marker.instance
  let sessionIds: Record<string, string> = {}
  /** Bumped at each reconnection: the event loop then counts from `resumeAfter`, the new server's number. */
  let generation = 0
  let resumeAfter: number | null = null
  let waiting: Array<() => void> = []
  const opened = new Set<string>()
  const listeners = new Map<string, Set<Listener>>()
  const emit = (name: string, payload: unknown) => listeners.get(name)?.forEach((listener) => listener(payload))

  /** One command, once: its answer, or DOWN when the server is not there to give one. */
  const send = async (cmd: string, args: Record<string, unknown>, keepalive?: boolean): Promise<{ ok?: unknown; err?: unknown } | typeof DOWN> => {
    let response: Response
    try {
      response = await fetchImpl(`/api/call/${cmd}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(args), keepalive })
    } catch {
      return DOWN
    }
    if (response.status === 503 || response.status === 403) return DOWN
    if (!response.ok) throw new Error(`The editor's server answered ${response.status}.`)
    return await response.json() as { ok?: unknown; err?: unknown }
  }

  /** Reads every open document again from the server that came back, which also starts it watching the file. */
  const resync = async () => {
    for (const path of [...opened]) {
      const answer = await send("editor_open", { path }).catch((): typeof DOWN => DOWN)
      if (answer === DOWN) return wentAway()
      if (typeof answer === "object" && "ok" in answer) emit("editor-changed", { path, ...(answer.ok as object) })
    }
  }

  let probing = false
  const probe = async () => {
    if (probing) return
    probing = true
    const started = Date.now()
    while (connection.state !== "connected") {
      try {
        const response = await fetchImpl("/api/hello", { headers })
        if (response.ok) {
          const hello = await response.json() as { instance?: string; documents?: string[]; sessions?: Record<string, string>; events?: number }
          const serves = new Set(hello.documents ?? [])
          if ([...opened].every((path) => serves.has(path))) {
            instance = hello.instance
            // The new server gave each document its own editor session: the selection goes to that one.
            sessionIds = hello.sessions ?? {}
            // Counted before the files are read again: a change made in between still arrives as an event.
            resumeAfter = typeof hello.events === "number" ? hello.events : null
            generation += 1
            setConnection({ state: "connected", since: 0 })
            await resync()
            // It went away again while the files were read: keep asking.
            if ((connection.state as ServedConnection["state"]) !== "connected") { await sleep(PROBE_FAST_MS); continue }
            const resume = waiting
            waiting = []
            resume.forEach((go) => go())
            break
          }
          setConnection({ state: "missing", since: connection.since })
        }
      } catch {
        // Not back yet.
      }
      await sleep(Date.now() - started < PROBE_FAST_FOR_MS ? PROBE_FAST_MS : PROBE_SLOW_MS)
    }
    probing = false
  }
  function wentAway() {
    if (connection.state === "connected") setConnection({ state: "reconnecting", since: Date.now() })
    void probe()
  }
  const whenBack = () => connection.state === "connected" ? Promise.resolve() : new Promise<void>((resolve) => { waiting.push(resolve) })

  /** `args` may be a function, read again at each attempt: what it sends can change once the server is back. */
  const call = async <T = unknown>(cmd: string, args: Record<string, unknown> | (() => Record<string, unknown>) = {}, keepalive?: boolean): Promise<T> => {
    for (;;) {
      await whenBack()
      const answer = await send(cmd, typeof args === "function" ? args() : args, keepalive)
      if (answer === DOWN) { wentAway(); continue }
      if ("err" in answer) throw answer.err
      return answer.ok as T
    }
  }

  let polling = false
  const poll = async () => {
    if (polling) return
    polling = true
    let after: number | null = typeof marker.events === "number" ? marker.events : null
    let counted = generation
    while ([...listeners.values()].some((set) => set.size > 0)) {
      await whenBack()
      if (counted !== generation) { counted = generation; after = resumeAfter }
      let response: Response
      try {
        response = await fetchImpl(`/api/events${after === null ? "" : `?after=${after}`}`, { headers })
      } catch {
        wentAway()
        continue
      }
      if (response.status === 503 || response.status === 403) { wentAway(); continue }
      try {
        if (!response.ok) throw new Error(String(response.status))
        const answer = await response.json() as { next: number; events: Array<{ name: string; payload: unknown }>; instance?: string }
        if (typeof answer.next !== "number" || !Array.isArray(answer.events)) throw new Error("not an answer for events")
        after = answer.next
        if (answer.instance && instance && answer.instance !== instance) {
          // Another server took the address over between two questions: read the files again.
          instance = answer.instance
          void resync()
          continue
        }
        instance ??= answer.instance
        for (const event of answer.events) emit(event.name, event.payload)
      } catch {
        // Not an answer it understood: ask again in a moment.
        await sleep(RETRY_MS)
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

  let recentUserChanges: string[] = []
  let contextSequence = 0
  const pageId = marker.editorSessionId ? crypto.randomUUID() : undefined
  let selectionSequence = 0
  return {
    version: 4,
    appVersion: marker.version,
    served: true,
    connection: {
      get: () => connection,
      subscribe: (watcher) => { watchers.add(watcher); return () => { watchers.delete(watcher) } },
    },
    editor: {
      open: (path) => { opened.add(path); return call("editor_open", { path }) },
      save: (path, state, baseDigest) => call("editor_save", { path, state, baseDigest }),
      saveDelta: (path, delta, baseDigest) => {
        if (!delta.reset) recentUserChanges = delta.updated.flatMap(({ node }) => {
          const id = (node as { id?: unknown })?.id
          return typeof id === "string" ? [id] : []
        }).slice(0, 50)
        return call("editor_save_delta", { path, delta, baseDigest })
      },
      setContext: pageId ? (path, visibleBlocks) => {
        const sequence = ++contextSequence
        return call("editor_context", () => ({
          path, sessionId: sessionIds[path] ?? marker.editorSessionId, pageId, sequence,
          context: visibleBlocks ? { visibleBlocks, recentUserChanges } : null,
        }), !visibleBlocks)
      } : undefined,
      close: (path) => { opened.delete(path); return call("editor_close", { path }) },
      setSelection: pageId ? (path, selection) => {
        if (canvasOrigin) window.parent.postMessage({ type: "underleaf-selection", selection }, canvasOrigin)
        const sequence = ++selectionSequence
        // The session is looked up at each attempt: a server that came back meanwhile gave the document a new one.
        return call("editor_set_selection", () => ({
          path, sessionId: sessionIds[path] ?? marker.editorSessionId, pageId, sequence, selection,
        }), selection === null)
      } : undefined,
      review: (path, request) => call("editor_review", { path, request }),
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
      serialize: (request) => call("markdown_export", { request }),
    },
    pdf: {
      render: (request) => call("pdf_render", { request }),
      save: (token) => {
        if (useCanvasHost.getState().host?.download) return hostDownloadUrl(fetchImpl, "/api/pdf/" + encodeURIComponent(token), "Document.pdf", marker.key)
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

let installed: ReturnType<typeof createServedApp> | undefined

export function installServedApp(): void {
  const marker = servedMarker()
  if (!marker) return
  installed = createServedApp(marker)
  ;(window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__ = installed
}

/** Whether a served page's server answers (`ServedConnection`); undefined anywhere else. */
export function servedConnection(): ServedConnectionStore | undefined {
  return installed?.connection
}
