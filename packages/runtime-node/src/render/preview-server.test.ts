import { request } from "node:http"
import { afterEach, describe, expect, it } from "vitest"
import type { PreviewEvent, PreviewState } from "./preview-writer"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { createLivePreviewHandler, mountLivePreview, previewIdFor, startLivePreviewServer, type LivePreviewServer, type PreviewSnapshot } from "./preview-server"

function fakeSource() {
  const listeners = new Set<(event: PreviewEvent) => void>()
  const states = new Map<string, PreviewState>()
  return {
    subscribe(listener: (event: PreviewEvent) => void) { listeners.add(listener); return () => { listeners.delete(listener) } },
    state: (path: string) => states.get(path),
    emit(event: PreviewEvent) { states.set(event.documentPath, event.state); for (const listener of listeners) listener(event) },
  }
}

/** Each "PDF" is a list of page labels; rasterizing turns each label into page bytes. */
const rasterize = async (pdf: Uint8Array) => {
  const labels = new TextDecoder().decode(pdf).split(",")
  return { pageCount: labels.length, pages: labels.map((label, index) => ({ pageNumber: index + 1, bytes: new TextEncoder().encode(label), width: 100, height: 140 })) }
}

const servers: LivePreviewServer[] = []
afterEach(async () => { await Promise.all(servers.splice(0).map((server) => server.close())) })

async function start(pdfs: Map<string, string>) {
  const source = fakeSource()
  const server = await startLivePreviewServer({ previews: source, port: 0, rasterize, readPdf: async (path) => new TextEncoder().encode(pdfs.get(path) ?? "") })
  servers.push(server)
  return { source, server }
}

const until = async (check: () => Promise<boolean>) => {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await check()) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error("timed out")
}

describe("live preview server", () => {
  it("serves changed pages after each render and reports only the pages that changed", async () => {
    const pdfs = new Map([["/p/report.pdf", "one,two"]])
    const { source, server } = await start(pdfs)
    const url = server.track("/p/report.underleaf")
    expect(url).toBe(`${server.url}d/${previewIdFor("/p/report.underleaf")}/`)
    const state = async () => (await (await fetch(`${url}state`)).json()) as PreviewSnapshot

    expect(await state()).toMatchObject({ name: "report", status: "waiting", pages: [] })
    source.emit({ documentPath: "/p/report.underleaf", phase: "rendered", state: { path: "/p/report.pdf", updatedAt: "2026-11-06T00:00:00Z" } })
    await until(async () => (await state()).status === "ready")
    const first = await state()
    expect(first.pages.map((page) => page.number)).toEqual([1, 2])
    expect(first.changed).toEqual([1, 2])
    expect(await (await fetch(`${url}page/2.png?h=${first.pages[1]!.hash}`)).text()).toBe("two")

    pdfs.set("/p/report.pdf", "one,TWO,three")
    source.emit({ documentPath: "/p/report.underleaf", phase: "rendered", state: { path: "/p/report.pdf" } })
    await until(async () => (await state()).pages.length === 3)
    expect((await state()).changed).toEqual([2, 3])
  })

  it("keeps the last good pages and shows the error when a render fails", async () => {
    const { source, server } = await start(new Map([["/p/a.pdf", "one"]]))
    const url = server.track("/p/a.underleaf")
    source.emit({ documentPath: "/p/a.underleaf", phase: "rendered", state: { path: "/p/a.pdf" } })
    source.emit({ documentPath: "/p/a.underleaf", phase: "failed", state: { path: "/p/a.pdf", error: "unknown variable: x" } })
    await until(async () => {
      const snapshot = (await (await fetch(`${url}state`)).json()) as PreviewSnapshot
      return snapshot.status === "failed" && snapshot.pages.length === 1
    })
    const snapshot = (await (await fetch(`${url}state`)).json()) as PreviewSnapshot
    expect(snapshot.error).toBe("unknown variable: x")
  })

  it("streams state over server-sent events", async () => {
    const { source, server } = await start(new Map([["/p/a.pdf", "one"]]))
    const url = server.track("/p/a.underleaf")
    const response = await fetch(`${url}events`)
    const reader = response.body!.getReader()
    const decoder = new TextDecoder()
    let text = ""
    source.emit({ documentPath: "/p/a.underleaf", phase: "rendering", state: { path: "/p/a.pdf" } })
    while (!text.includes('"status":"rendering"')) text += decoder.decode((await reader.read()).value)
    expect(text).toContain("event: state")
    await reader.cancel()
  })

  it("only answers localhost, never serves untracked documents, and redirects to the only document", async () => {
    const { server } = await start(new Map())
    const forged = await new Promise<number | undefined>((resolve, reject) => {
      request(server.url, { headers: { host: "evil.example" } }, (response) => { response.resume(); resolve(response.statusCode) }).on("error", reject).end()
    })
    expect(forged).toBe(403)
    expect((await fetch(`${server.url}d/${previewIdFor("/etc/passwd")}/`)).status).toBe(404)
    const url = server.track("/p/a.underleaf")
    const root = await fetch(server.url, { redirect: "manual" })
    expect(root.status).toBe(302)
    expect(new URL(root.headers.get("location")!, server.url).href).toBe(url)
    expect(await (await fetch(url)).text()).toContain("EventSource(\"events\")")
  })

  it("mounts under /preview/ on another server and leaves its other routes alone", async () => {
    const handler = createLivePreviewHandler({ previews: fakeSource(), rasterize })
    const mount = mountLivePreview(() => handler)
    const host = createServer((request, response) => {
      const url = new URL(request.url ?? "/", "http://localhost")
      if (!mount(request, response, url)) { response.writeHead(200); response.end("editor") }
    })
    await new Promise<void>((resolve) => host.listen(0, "127.0.0.1", resolve))
    try {
      const origin = `http://127.0.0.1:${(host.address() as AddressInfo).port}`
      const path = handler.track("/p/a.underleaf")
      expect(await (await fetch(`${origin}/preview/${path}state`)).json()).toMatchObject({ name: "a", status: "waiting" })
      expect(await (await fetch(`${origin}/live/123`)).text()).toBe("editor")
    } finally {
      handler.close()
      await new Promise((resolve) => host.close(resolve))
    }
  })
})
