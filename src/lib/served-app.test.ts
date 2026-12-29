import { describe, expect, it, vi } from "vitest"
import { createServedApp } from "./served-app"

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
}

describe("served-app", () => {
  it("sends the editor's commands to the server with its key and returns the answer", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ ok: { fileDigest: "d1" } }))
    const app = createServedApp({ key: "k" }, fetchImpl as unknown as typeof fetch)
    await expect(app.editor!.saveDelta("/a.underleaf", { updated: [] }, "d0")).resolves.toEqual({ fileDigest: "d1" })
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe("/api/call/editor_save_delta")
    expect((init.headers as Record<string, string>)["x-underleaf-key"]).toBe("k")
    expect(JSON.parse(String(init.body))).toEqual({ path: "/a.underleaf", delta: { updated: [] }, baseDigest: "d0" })
  })

  it("rejects with the engine's error", async () => {
    const failing = createServedApp({ key: "k" }, (async () => jsonResponse({ err: "No such file" })) as unknown as typeof fetch)
    await expect(failing.editor!.open("/a.underleaf")).rejects.toBe("No such file")
  })

  it("keeps a save waiting while the server is away, reads the file again when one is back with the document, then sends it", async () => {
    let up = true
    let servesIt = false
    const calls: string[] = []
    const fetchImpl = vi.fn(async (url: string) => {
      calls.push(url)
      if (!up) throw new TypeError("Failed to fetch")
      if (url === "/api/hello") return jsonResponse({ instance: "new", documents: servesIt ? ["/a.underleaf"] : ["/other.underleaf"] })
      if (url === "/api/call/editor_open") return jsonResponse({ ok: { fileDigest: "d5", document: { title: "A" } } })
      if (url.startsWith("/api/events")) return new Promise<Response>((resolve) => setTimeout(() => resolve(jsonResponse({ next: 1, events: [], instance: "new" })), 20))
      return jsonResponse({ ok: { fileDigest: "d6" } })
    })
    const app = createServedApp({ key: "k", instance: "old" }, fetchImpl as unknown as typeof fetch)
    await app.editor!.open("/a.underleaf")
    const states: string[] = []
    app.connection.subscribe(() => states.push(app.connection.get().state))
    const changes: unknown[] = []
    app.editor!.onChanged((change) => changes.push(change))
    up = false
    const saved = app.editor!.saveDelta("/a.underleaf", { updated: [] }, "d4")
    await vi.waitFor(() => expect(app.connection.get().state).toBe("reconnecting"))
    up = true
    await vi.waitFor(() => expect(app.connection.get().state).toBe("missing"), { timeout: 3000 })
    servesIt = true
    await expect(saved).resolves.toEqual({ fileDigest: "d6" })
    expect(states).toEqual(["reconnecting", "missing", "connected"])
    expect(changes).toContainEqual({ path: "/a.underleaf", fileDigest: "d5", document: { title: "A" } })
    // The file was read again before the waiting save went out.
    expect(calls.lastIndexOf("/api/call/editor_open")).toBeLessThan(calls.lastIndexOf("/api/call/editor_save_delta"))
  })

  it.each(["unavailable", "open error"])("keeps saves queued during resync (%s) and counts events from hello", async (failure) => {
    let up = false
    let openFails = 1
    const asked: string[] = []
    const fetchImpl = vi.fn(async (url: string) => {
      asked.push(url)
      if (url === "/api/hello") {
        if (!up) throw new TypeError("Failed to fetch")
        return jsonResponse({ instance: "n", documents: ["/a.underleaf"], events: 12 })
      }
      if (url === "/api/call/editor_open" && asked.includes("/api/hello")) {
        if (openFails-- > 0) return failure === "unavailable" ? new Response("", { status: 503 }) : jsonResponse({ err: "Can't open file" })
        return jsonResponse({ ok: { fileDigest: "d1", document: {} } })
      }
      if (url.startsWith("/api/events")) {
        if (!up) throw new TypeError("Failed to fetch")
        return new Promise<Response>((resolve) => setTimeout(() => resolve(jsonResponse({ next: 12, events: [], instance: "n" })), 20))
      }
      if (!up && url !== "/api/call/editor_open") throw new TypeError("Failed to fetch")
      return jsonResponse({ ok: { fileDigest: "d2" } })
    })
    const app = createServedApp({ key: "k", instance: "o", events: 3 }, fetchImpl as unknown as typeof fetch)
    await app.editor!.open("/a.underleaf")
    const stop = app.editor!.onChanged(() => undefined)
    await vi.waitFor(() => expect(app.connection.get().state).toBe("reconnecting"))
    up = true
    const saved = app.editor!.saveDelta("/a.underleaf", { updated: [] }, "d0")
    await expect(saved).resolves.toEqual({ fileDigest: "d2" })
    expect(asked.filter(url => url === "/api/call/editor_open")).toHaveLength(3)
    expect(asked.indexOf("/api/call/editor_save_delta")).toBeGreaterThan(asked.lastIndexOf("/api/call/editor_open"))
    expect(app.connection.get().state).toBe("connected")
    await vi.waitFor(() => expect(asked).toContain("/api/events?after=12"))
    stop()
  }, 10_000)

  it("reads the files again when another server answers for events, and asks it from its own count", async () => {
    const asked: string[] = []
    const sessions: string[] = []
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      asked.push(url)
      if (url === "/api/hello") return jsonResponse({ instance: "b", documents: ["/a.underleaf"], sessions: { "/a.underleaf": "fresh" }, events: 3 })
      if (url === "/api/call/editor_set_selection") sessions.push(JSON.parse(String(init?.body)).sessionId)
      if (url === "/api/call/editor_open") return jsonResponse({ ok: { fileDigest: "d9", document: {} } })
      if (url.startsWith("/api/events")) {
        if (asked.filter((u) => u.startsWith("/api/events")).length === 1) return jsonResponse({ next: 3, events: [], instance: "b" })
        return new Promise<Response>((resolve) => setTimeout(() => resolve(jsonResponse({ next: 3, events: [], instance: "b" })), 5))
      }
      return jsonResponse({ ok: null })
    })
    const app = createServedApp({ key: "k", events: 40, instance: "a", editorSessionId: "old" }, fetchImpl as unknown as typeof fetch)
    await app.editor!.open("/a.underleaf")
    const changes: unknown[] = []
    const stop = app.editor!.onChanged((change) => changes.push(change))
    await vi.waitFor(() => expect(changes).toEqual([{ path: "/a.underleaf", fileDigest: "d9", document: {} }]))
    expect(asked).toContain("/api/events?after=40")
    await vi.waitFor(() => expect(asked).toContain("/api/events?after=3"))
    await app.editor!.setSelection!("/a.underleaf", null)
    expect(sessions).toEqual(["fresh"])
    stop()
  })

  it("sends an upload's bytes as base64", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ ok: { url: "a.assets/x.png" } }))
    const app = createServedApp({ key: "k" }, fetchImpl as unknown as typeof fetch)
    await app.editor!.upload("/a.underleaf", "x.png", "image/png", new Uint8Array([1, 2, 3]).buffer)
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(JSON.parse(String(init.body)).bytes).toBe("AQID")
  })

  it("publishes a highlight and clears it on the same page in order", async () => {
    const fetchImpl = vi.fn(async (_url: string, _init: RequestInit) => jsonResponse({ ok: null }))
    const app = createServedApp({ key: "k", editorSessionId: "session" }, fetchImpl as unknown as typeof fetch)
    const selection = { text: "highlight", blockIds: ["p1"], truncated: false }
    await app.editor!.setSelection!("/a.underleaf", selection)
    await app.editor!.setSelection!("/a.underleaf", null)
    const [[url, first], [, second]] = fetchImpl.mock.calls
    const selected = JSON.parse(String(first.body))
    expect(url).toBe("/api/call/editor_set_selection")
    expect(selected).toEqual({ path: "/a.underleaf", sessionId: "session", pageId: expect.any(String), sequence: 1, selection })
    expect(JSON.parse(String(second.body))).toEqual({ ...selected, sequence: 2, selection: null })
    expect(second.keepalive).toBe(true)
  })

  it("sends a highlight made while the server was away to the new server's session", async () => {
    let up = true
    const bodies: Array<Record<string, unknown>> = []
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      if (!up) throw new TypeError("Failed to fetch")
      if (url === "/api/hello") return jsonResponse({ instance: "new", documents: ["/a.underleaf"], sessions: { "/a.underleaf": "fresh" } })
      if (url === "/api/call/editor_open") return jsonResponse({ ok: { fileDigest: "d1", document: {} } })
      if (url === "/api/call/editor_set_selection") bodies.push(JSON.parse(String(init?.body)))
      if (url.startsWith("/api/events")) return new Promise<Response>((resolve) => setTimeout(() => resolve(jsonResponse({ next: 1, events: [], instance: "new" })), 20))
      return jsonResponse({ ok: null })
    })
    const app = createServedApp({ key: "k", instance: "old", editorSessionId: "stale" }, fetchImpl as unknown as typeof fetch)
    await app.editor!.open("/a.underleaf")
    up = false
    const sent = app.editor!.setSelection!("/a.underleaf", { text: "hi", blockIds: ["p1"], truncated: false })
    await vi.waitFor(() => expect(app.connection.get().state).toBe("reconnecting"))
    up = true
    await sent
    expect(bodies.map((body) => body.sessionId)).toEqual(["fresh"])
  })

  it("passes on changes to the file from the event the page was served at, and stops asking once nobody listens", async () => {
    const asked: string[] = []
    let answered = 0
    const fetchImpl = vi.fn(async (url: string) => {
      asked.push(url)
      answered += 1
      if (answered === 1) return jsonResponse({ next: 8, events: [{ name: "editor-changed", payload: { path: "/a.underleaf", fileDigest: "d2" } }] })
      return new Promise<Response>((resolve) => setTimeout(() => resolve(jsonResponse({ next: 8, events: [] })), 5))
    })
    const app = createServedApp({ key: "k", events: 7 }, fetchImpl as unknown as typeof fetch)
    const changes: unknown[] = []
    const stop = app.editor!.onChanged((change) => changes.push(change))
    await vi.waitFor(() => expect(changes).toHaveLength(1))
    expect(asked[0]).toBe("/api/events?after=7")
    await vi.waitFor(() => expect(asked[1]).toBe("/api/events?after=8"))
    stop()
    const count = asked.length
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(asked.length).toBeLessThanOrEqual(count + 1)
  })
})
