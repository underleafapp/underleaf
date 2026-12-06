import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { request as httpRequest } from "node:http"
import { tmpdir } from "node:os"
import path from "node:path"
import { gunzipSync, gzipSync } from "node:zlib"
import * as Y from "yjs"
import WebSocket from "ws"
import { RoomConnection, type RoomSocket } from "@underleaf/live-room/client"
import { metadataMap } from "@underleaf/live-room/document"
import { UNDERLEAF_DOCUMENT_SCHEMA } from "@underleaf/document-core/schema"
import { startLocalEditorServer, type LocalEditorServer } from "./server"
import type { LocalAgentHost } from "../agent-host/host"

let root: string
let editor: string
let server: LocalEditorServer | undefined

const document = UNDERLEAF_DOCUMENT_SCHEMA.parse({
  version: 2, schemaRevision: 2, id: "local-doc", title: "Local", content: [{ id: "p", type: "p", children: [{ text: "Hello" }] }],
  publishing: {}, variables: [], createdAt: "2026-11-06", updatedAt: "2026-11-06",
})

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "underleaf-local-editor-"))
  editor = path.join(root, ".editor")
  await mkdir(path.join(editor, "assets"), { recursive: true })
  await writeFile(path.join(editor, "index.html"), "<!doctype html><html><head><title>Underleaf</title></head><body></body></html>")
  await writeFile(path.join(editor, "assets", "app.js"), "console.log('app')")
  await writeFile(path.join(root, "report.underleaf"), `${JSON.stringify(document, null, 2)}\n`)
})
afterEach(async () => {
  await server?.close()
  server = undefined
  await rm(root, { recursive: true, force: true })
})

async function start() {
  server = await startLocalEditorServer({ root, editorDirectories: [path.join(root, "missing"), editor], snapshotDelayMs: 20 })
  return server
}

function get(url: string, host?: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url)
    const call = httpRequest({ host: parsed.hostname, port: parsed.port, path: `${parsed.pathname}${parsed.search}`, headers: host ? { Host: host } : {} }, (response) => {
      let body = ""
      response.setEncoding("utf8")
      response.on("data", (chunk: string) => { body += chunk })
      response.on("end", () => resolve({ status: response.statusCode ?? 0, body }))
    })
    call.on("error", reject)
    call.end()
  })
}

const until = async (check: () => Promise<boolean> | boolean, timeoutMs = 3000) => {
  const deadline = Date.now() + timeoutMs
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error("Timed out")
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

describe("local editor server", () => {
  it("serves the editor shell in local mode without an account", async () => {
    const running = await start()
    const session = await running.openFile({ kind: "local", path: "report.underleaf" })
    expect(session.url).toBe(`${running.url}/live/${session.sessionId}`)
    const shell = await get(session.url)
    expect(shell.status).toBe(200)
    expect(shell.body).toContain("window.__UNDERLEAF_LOCAL__")
    expect((await get(`${running.url}/assets/app.js`)).body).toContain("app")
    expect((await get(`${running.url}/assets/../../report.underleaf`)).body).not.toContain("local-doc")
    const loaded = JSON.parse((await get(`${running.url}/api/live/sessions/${session.sessionId}`)).body)
    expect(loaded.document.title).toBe("Local")
    expect((await get(`${running.url}/api/drafts`)).status).toBe(404)
    expect(shell.body).not.toContain("telemetry")
  })

  it("passes the analytics install id to the page only when the CLI allows it", async () => {
    server = await startLocalEditorServer({ root, editorDirectories: [editor], telemetry: { installId: "11111111-1111-4111-8111-111111111111", version: "1.0.0</script>" } })
    const shell = (await get(`${server.url}/`)).body
    expect(shell).toContain('"installId":"11111111-1111-4111-8111-111111111111"')
    expect(shell).not.toContain("1.0.0</script>")
  })

  it("reads and changes the analytics choice for pages it served only", async () => {
    const config = path.join(root, ".config")
    server = await startLocalEditorServer({ root, editorDirectories: [editor], telemetryDirectory: config })
    const status = async () => (await fetch(`${server!.url}/api/local/telemetry`)).json()
    const put = (enabled: unknown, headers: Record<string, string> = { Origin: server!.url }) =>
      fetch(`${server!.url}/api/local/telemetry`, { method: "PUT", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify({ enabled }) })
    expect(await status()).toMatchObject({ enabled: expect.any(Boolean) })
    expect((await put(false, {})).status).toBe(403)
    expect((await put("off")).status).toBe(400)
    expect((await put(true)).status).toBe(200)
    expect(JSON.parse(await readFile(path.join(config, "telemetry.json"), "utf8")).enabled).toBe(true)
  })

  it("lists, creates, opens and trashes the folder's documents for pages it served", async () => {
    await mkdir(path.join(root, "drafts"))
    await writeFile(path.join(root, "drafts", "notes.underleaf"), `${JSON.stringify({ ...document, id: "notes", title: "Notes" }, null, 2)}\n`)
    await mkdir(path.join(root, ".hidden"))
    await writeFile(path.join(root, ".hidden", "skip.underleaf"), "{}")
    const running = await start()
    const post = (route: string, body: unknown, origin = running.url) =>
      fetch(`${running.url}/api/local/${route}`, { method: "POST", headers: { "Content-Type": "application/json", Origin: origin }, body: JSON.stringify(body) })
    const list = async () => JSON.parse((await get(`${running.url}/api/local/files`)).body) as { folder: string; files: { path: string; title: string; open: boolean }[] }

    const listed = await list()
    expect(listed.folder).toBe(path.basename(root))
    expect(listed.files.map((entry) => [entry.path, entry.title]).sort()).toEqual([["drafts/notes.underleaf", "Notes"], ["report.underleaf", "Local"]])

    expect((await post("files", { title: "Paper" }, "https://evil.example")).status).toBe(403)
    const created = await post("files", { title: "Paper: draft/1" })
    expect(created.status).toBe(201)
    const made = await created.json() as { path: string; url: string }
    expect(made.path).toBe("Paper draft1.underleaf")
    expect(made.url).toMatch(/^\/live\/[0-9a-f-]{36}$/)
    expect(JSON.parse(await readFile(path.join(root, made.path), "utf8")).title).toBe("Paper: draft/1")
    expect(((await (await post("files", { title: "Paper: draft/1" })).json()) as { path: string }).path).toBe("Paper draft1 2.underleaf")

    const opened = await (await post("open", { path: "report.underleaf" })).json() as { url: string }
    expect(opened.url).toMatch(/^\/live\//)
    expect((await list()).files.find((entry) => entry.path === "report.underleaf")?.open).toBe(true)
    expect((await post("open", { path: "../outside.underleaf" })).status).toBeGreaterThanOrEqual(400)

    expect((await post("trash", { path: "drafts/notes.underleaf" })).status).toBe(200)
    expect((await list()).files.some((entry) => entry.path === "drafts/notes.underleaf")).toBe(false)
    expect(JSON.parse(await readFile(path.join(root, "drafts", ".notes.underleaf.state.json"), "utf8"))).toEqual({ starred: false, trashed: true })
    const trash = JSON.parse((await get(`${running.url}/api/local/files?trashed=1`)).body) as { files: { path: string }[] }
    expect(trash.files.map((entry) => entry.path)).toEqual(["drafts/notes.underleaf"])
    expect((await post("delete", { path: "report.underleaf" })).status).toBe(409)
    expect((await post("restore", { path: "drafts/notes.underleaf" })).status).toBe(200)
    expect((await list()).files.some((entry) => entry.path === "drafts/notes.underleaf")).toBe(true)
    await post("trash", { path: "drafts/notes.underleaf" })
    expect((await post("delete", { path: "drafts/notes.underleaf" })).status).toBe(200)
    await expect(readFile(path.join(root, "drafts", "notes.underleaf"))).rejects.toThrow()
  })

  it("exports a document with its images as .uleaf and imports it back as a copy", async () => {
    const withImage = { ...document, content: [{ id: "img", type: "img", url: "report.assets/photo.png", children: [{ text: "" }] }] }
    await writeFile(path.join(root, "report.underleaf"), `${JSON.stringify(withImage, null, 2)}\n`)
    await mkdir(path.join(root, "report.assets"))
    await writeFile(path.join(root, "report.assets", "photo.png"), Buffer.from([137, 80, 78, 71]))
    const running = await start()
    const exported = await fetch(`${running.url}/api/local/export?path=report.underleaf`)
    expect(exported.status).toBe(200)
    expect(exported.headers.get("content-disposition")).toContain('filename="Local.uleaf"')
    const bytes = new Uint8Array(await exported.arrayBuffer())

    expect((await fetch(`${running.url}/api/local/import`, { method: "POST", headers: { Origin: "https://evil.example" }, body: bytes })).status).toBe(403)
    expect((await fetch(`${running.url}/api/local/import`, { method: "POST", headers: { Origin: running.url }, body: "not a document" })).status).toBe(400)
    const imported = await fetch(`${running.url}/api/local/import`, { method: "POST", headers: { Origin: running.url }, body: bytes })
    expect(imported.status).toBe(201)
    const made = await imported.json() as { path: string; url: string }
    expect(made.path).toBe("Local.underleaf")
    expect(made.url).toMatch(/^\/live\//)
    const copy = JSON.parse(await readFile(path.join(root, "Local.underleaf"), "utf8"))
    expect(copy.id).not.toBe(document.id)
    expect(copy.content[0].url).toBe("Local.assets/photo.png")
    expect([...await readFile(path.join(root, "Local.assets", "photo.png"))]).toEqual([137, 80, 78, 71])
  })

  it("answers inline AI with the local agent, for pages it served", async () => {
    const prompts: string[] = []
    const agents: LocalAgentHost = {
      list: async () => [],
      run: async () => undefined,
      complete: async (request) => { prompts.push(request.prompt); return "```\nBetter text.\n```" },
    }
    server = await startLocalEditorServer({ root, editorDirectories: [editor], agents })
    const ask = (body: unknown, origin = server!.url) => fetch(`${server!.url}/api/inline-ai`, { method: "POST", headers: { "Content-Type": "application/json", Origin: origin }, body: JSON.stringify(body) })
    expect((await ask({ text: "x", action: "rewrite" }, "https://evil.example")).status).toBe(403)
    expect((await ask({ text: "x", action: "nonsense" })).status).toBe(400)
    const answer = await ask({ text: "Bad text.", action: "rewrite", context: "code" })
    expect(await answer.json()).toEqual({ result: "Better text." })
    expect(prompts[0]).toContain("Bad text.")
    const without = await startLocalEditorServer({ root, editorDirectories: [editor] })
    try {
      const response = await fetch(`${without.url}/api/inline-ai`, { method: "POST", headers: { "Content-Type": "application/json", Origin: without.url }, body: "{}" })
      expect(response.status).toBe(503)
    } finally { await without.close() }
  })

  it("serves gzip-stored assets compressed, or inflated when gzip is not accepted", async () => {
    await writeFile(path.join(editor, "assets", "big.js.gz"), gzipSync("console.log('big')"))
    const running = await start()
    const fetchAsset = (acceptEncoding?: string) => new Promise<{ headers: Record<string, unknown>, body: Buffer }>((resolve, reject) => {
      const url = new URL(`${running.url}/assets/big.js`)
      const call = httpRequest({ host: url.hostname, port: url.port, path: url.pathname, headers: acceptEncoding ? { "Accept-Encoding": acceptEncoding } : {} }, (response) => {
        const chunks: Buffer[] = []
        response.on("data", (chunk: Buffer) => chunks.push(chunk))
        response.on("end", () => resolve({ headers: response.headers, body: Buffer.concat(chunks) }))
      })
      call.on("error", reject)
      call.end()
    })
    const compressed = await fetchAsset("gzip, deflate, br")
    expect(compressed.headers["content-encoding"]).toBe("gzip")
    expect(compressed.headers["content-type"]).toContain("text/javascript")
    expect(gunzipSync(compressed.body).toString()).toBe("console.log('big')")
    const plain = await fetchAsset()
    expect(plain.headers["content-encoding"]).toBeUndefined()
    expect(plain.body.toString()).toBe("console.log('big')")
    expect(Number(plain.headers["content-length"])).toBe(plain.body.length)
  })

  it("refuses other hosts and reuses one session per file", async () => {
    const running = await start()
    const first = await running.openFile({ kind: "local", path: "report.underleaf" })
    const second = await running.openFile({ kind: "local", path: path.join(root, "report.underleaf") })
    expect(second.sessionId).toBe(first.sessionId)
    expect((await get(`${running.url}/api/live/sessions/${first.sessionId}`, "evil.example")).status).toBe(421)
  })

  it("writes editor changes to the file and merges outside changes into the room", async () => {
    const running = await start()
    const session = await running.openFile({ kind: "local", path: "report.underleaf" })
    const socketUrl = `${running.url.replace("http", "ws")}/api/live/sessions/${session.sessionId}/connect`
    const ydoc = new Y.Doc()
    let synced = false
    const connection = new RoomConnection({
      ydoc,
      reconnect: false,
      connect: () => new WebSocket(socketUrl, { headers: { Origin: running.url } }) as unknown as RoomSocket,
      onSynced: () => { synced = true },
    })
    try {
      await until(() => synced)
      metadataMap(ydoc).set("title", "Edited in the editor")
      await until(async () => JSON.parse(await readFile(session.path, "utf8")).title === "Edited in the editor")

      // The version is recorded just after the file is written.
      type VersionList = { versions: { version: number; summary: string }[] }
      let versions: VersionList = { versions: [] }
      await until(async () => {
        versions = JSON.parse((await get(`${running.url}/api/drafts/local-doc/versions?limit=50`)).body) as VersionList
        return versions.versions[0]?.summary === "Edited in the editor"
      })
      const first = JSON.parse((await get(`${running.url}/api/drafts/local-doc/versions/${versions.versions.at(-1)!.version}`)).body) as { document: { title: string } }
      expect(first.document.title).toBe("Local")

      await writeFile(session.path, `${JSON.stringify({ ...document, title: "Edited by an agent" }, null, 2)}\n`)
      await until(() => metadataMap(ydoc).get("title") === "Edited by an agent")
    } finally {
      connection.destroy()
    }
  })

  it("shows an outside write after sync() without rewriting the file, and falls back to a free port", async () => {
    const running = await start()
    const busy = await startLocalEditorServer({ root, editorDirectories: [editor], port: Number(new URL(running.url).port), portFallback: true })
    try { expect(busy.url).not.toBe(running.url) } finally { await busy.close() }
    const session = await running.openFile({ kind: "local", path: "report.underleaf" })
    const ydoc = new Y.Doc()
    let synced = false
    const connection = new RoomConnection({
      ydoc,
      reconnect: false,
      connect: () => new WebSocket(`${running.url.replace("http", "ws")}/api/live/sessions/${session.sessionId}/connect`, { headers: { Origin: running.url } }) as unknown as RoomSocket,
      onSynced: () => { synced = true },
    })
    try {
      await until(() => synced)
      // An empty text before an inline reference is dropped by the room's Yjs form; that alone must not cause a write-back.
      const content = [...document.content, { id: "t", type: "h1", children: [{ text: "Results" }] }, { id: "q", type: "p", children: [{ text: "" }, { id: "r", type: "ref", target: "t", children: [{ text: "" }] }, { text: " shows it." }] }]
      const written = `${JSON.stringify({ ...document, content, title: "Agent title", updatedAt: "2026-11-07" }, null, 2)}\n`
      await writeFile(session.path, written)
      await session.sync?.()
      // sync() sends it to the editor at once: it arrives over the socket well
      // before the 200 ms watcher debounce would have picked the write up.
      await until(() => metadataMap(ydoc).get("title") === "Agent title", 150)
      // Merging it must not write the same content back (that would make the agent's fileDigest stale).
      await new Promise((resolve) => setTimeout(resolve, 300))
      expect(await readFile(session.path, "utf8")).toBe(written)
    } finally {
      connection.destroy()
    }
  })

  it("rejects sockets from pages it did not serve", async () => {
    const running = await start()
    const session = await running.openFile({ kind: "local", path: "report.underleaf" })
    const socket = new WebSocket(`${running.url.replace("http", "ws")}/api/live/sessions/${session.sessionId}/connect`, { headers: { Origin: "https://evil.example" } })
    const outcome = await new Promise<string>((resolve) => {
      socket.on("open", () => resolve("open"))
      socket.on("error", () => resolve("rejected"))
    })
    expect(outcome).toBe("rejected")
  })

  it("stores added images beside the document and serves them back", async () => {
    const running = await start()
    const session = await running.openFile({ kind: "local", path: "report.underleaf" })
    const png = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex")
    const put = (origin: string) => fetch(`${running.url}/api/uploads/abc-123`, { method: "PUT", headers: { "Content-Type": "image/png", Origin: origin, "x-draft-id": "local-doc" }, body: png })
    expect((await put("https://evil.example")).status).toBe(403)
    const uploaded = await (await put(running.url)).json() as { url: string }
    expect(uploaded.url).toBe("report.assets/abc-123.png")
    expect(await readFile(path.join(root, "report.assets", "abc-123.png"))).toEqual(png)
    const served = await fetch(new URL(uploaded.url, session.url))
    expect(Buffer.from(await served.arrayBuffer())).toEqual(png)
    const notAsset = await fetch(`${running.url}/live/report.underleaf`)
    expect(notAsset.status).toBe(404)
    expect(await notAsset.text()).not.toContain("local-doc")
  })

  it("converts HEIC photos to JPEG for pages it served", async () => {
    const running = await start()
    const heic = await readFile(new URL("../import/fixtures/sample.heic", import.meta.url))
    const convert = (origin: string, type = "image/heic") => fetch(`${running.url}/api/local/convert-image`, { method: "POST", headers: { "Content-Type": type, Origin: origin, "x-filename": "IMG_0001.HEIC" }, body: heic })
    expect((await convert("https://evil.example")).status).toBe(403)
    expect((await convert(running.url, "image/png")).status).toBe(415)
    const converted = await convert(running.url)
    expect(converted.status).toBe(200)
    expect(converted.headers.get("content-type")).toBe("image/jpeg")
    expect(Buffer.from(await converted.arrayBuffer()).subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]))
    const broken = await fetch(`${running.url}/api/local/convert-image`, { method: "POST", headers: { "Content-Type": "image/heic", Origin: running.url }, body: Buffer.from("not a heic") })
    expect(broken.status).toBe(422)
  })

  it("runs an agent on the open file for pages it served, one run per file", async () => {
    const runs: { file: string; prompt: string }[] = []
    let release!: () => void
    const held = new Promise<void>((resolve) => { release = resolve })
    const agents: LocalAgentHost = {
      list: async () => [{ id: "claude", name: "Claude", available: true, models: [] }, { id: "codex", name: "Codex", available: false, models: [] }],
      async run(request, emit, signal) {
        runs.push({ file: request.file, prompt: request.prompt })
        emit({ type: "session", id: "s-1" })
        await Promise.race([held, new Promise((resolve) => signal.addEventListener("abort", resolve))])
        emit({ type: "text", text: "Done." })
        emit({ type: "done", ok: true })
      },
      complete: async () => "",
    }
    server = await startLocalEditorServer({ root, editorDirectories: [editor], snapshotDelayMs: 20, agents })
    const session = await server.openFile({ kind: "local", path: "report.underleaf" })
    expect(JSON.parse((await get(`${server.url}/api/local-agent`)).body)).toEqual({ enabled: true, agents: await agents.list() })
    const post = (origin: string, body: unknown = { agent: "claude", sessionId: session.sessionId, prompt: "Fix the typo." }) =>
      fetch(`${server!.url}/api/local-agent/runs`, { method: "POST", headers: { "Content-Type": "application/json", Origin: origin }, body: JSON.stringify(body) })

    expect((await post("https://evil.example")).status).toBe(403)
    expect((await post(server.url, { agent: "claude", sessionId: crypto.randomUUID(), prompt: "x" })).status).toBe(404)
    expect((await post(server.url, { agent: "gpt", sessionId: session.sessionId, prompt: "x" })).status).toBe(400)
    const first = await post(server.url)
    expect(first.headers.get("content-type")).toContain("application/x-ndjson")
    await until(() => runs.length === 1)
    expect(runs[0]).toEqual({ file: session.path, prompt: "Fix the typo." })
    expect((await post(server.url)).status).toBe(409)
    release()
    const lines = (await first.text()).trim().split("\n").map((line) => JSON.parse(line))
    expect(lines).toEqual([{ type: "session", id: "s-1" }, { type: "text", text: "Done." }, { type: "done", ok: true }])
  })

  it("says agents are off when the editor was started without them", async () => {
    const running = await start()
    expect(JSON.parse((await get(`${running.url}/api/local-agent`)).body)).toEqual({ enabled: false, agents: [] })
  })

  it("explains when the editor build is missing", async () => {
    await expect(startLocalEditorServer({ root, editorDirectories: [path.join(root, "missing")] })).rejects.toMatchObject({ code: "CAPABILITY_UNAVAILABLE" })
  })
})
