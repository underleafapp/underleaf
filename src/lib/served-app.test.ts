import { describe, expect, it, vi } from "vitest"
import { createServedApp } from "./served-app"

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
}

describe("served-app", () => {
  it("sends the editor's commands to the server with its key and returns the answer", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ ok: { fileDigest: "d1" } }))
    const app = createServedApp({ key: "k" }, fetchImpl as unknown as typeof fetch)
    await expect(app.editor!.save("/a.underleaf", { content: [] , title: "", publishing: {}, variables: [] }, "d0")).resolves.toEqual({ fileDigest: "d1" })
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe("/api/call/editor_save")
    expect((init.headers as Record<string, string>)["x-underleaf-key"]).toBe("k")
    expect(JSON.parse(String(init.body))).toEqual({ path: "/a.underleaf", state: { content: [], title: "", publishing: {}, variables: [] }, baseDigest: "d0" })
  })

  it("rejects with the engine's error, and says what to do when the key is refused", async () => {
    const failing = createServedApp({ key: "k" }, (async () => jsonResponse({ err: "No such file" })) as unknown as typeof fetch)
    await expect(failing.editor!.open("/a.underleaf")).rejects.toBe("No such file")
    const refused = createServedApp({ key: "k" }, (async () => new Response("", { status: 403 })) as unknown as typeof fetch)
    await expect(refused.editor!.open("/a.underleaf")).rejects.toThrow("underleaf open")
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
