/**
 * `underleaf open <file>`: the editor served to a plain browser (no app), as an agent's built-in
 * browser opens it. The page saves to the file, shows outside writes (the command line, as an agent
 * would make them) live, prints PDFs through the app, and the server refuses anyone without its key.
 */
import { spawn, execFileSync, type ChildProcess } from "node:child_process"
import { request as httpRequest } from "node:http"
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { chromium, test as base, expect, type Browser, type Page } from "@playwright/test"
import { h, p, withIds, type Node } from "../support/app"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const cli = path.join(root, "target/debug/underleaf")
const pages = process.env.E2E_PAGES ?? path.join(root, "dist")

interface Served {
  dir: string
  file: string
  url: string
  origin: string
  page: Page
  /** The document as the file holds it now. */
  read(): { title: string; content: Array<Record<string, unknown>> }
  /** Writes Markdown at the end of the document through the command line, as an agent does. */
  agentWrites(markdown: string): void
  /** Stops the server; `start` runs it again on the same port. */
  stop(): void
  start(): Promise<void>
}

function textOf(node: unknown): string {
  if (!node || typeof node !== "object") return ""
  if ("text" in node) return String((node as { text: unknown }).text)
  return ((node as { children?: unknown[] }).children ?? []).map(textOf).join("")
}

function writeDocument(file: string, title: string, content: Node[]): void {
  const now = new Date().toISOString()
  writeFileSync(file, JSON.stringify({ version: 2, schemaRevision: 2, id: crypto.randomUUID(), title, content: withIds(content), variables: [], publishing: {}, createdAt: now, updatedAt: now }, null, 2))
}

/** Starts `underleaf open` and waits for the address it prints. */
async function serve(file: string, env: Record<string, string> = {}, port?: number): Promise<{ child: ChildProcess; url: string }> {
  const child = spawn(cli, ["open", file, ...(port ? ["--port", String(port)] : [])], { env: { ...process.env, UNDERLEAF_PAGES: pages, UNDERLEAF_CONFIG_DIR: path.dirname(file), DO_NOT_TRACK: "1", ...env }, stdio: ["ignore", "pipe", "pipe"] })
  const url = await new Promise<string>((resolve, reject) => {
    let out = ""
    let err = ""
    child.stdout!.on("data", (chunk) => {
      out += String(chunk)
      const line = out.split("\n").find((l) => l.startsWith("http://"))
      if (line) resolve(line.trim())
    })
    child.stderr!.on("data", (chunk) => { err += String(chunk) })
    child.on("exit", (code) => reject(new Error(`underleaf open exited (${code}): ${err}`)))
  })
  return { child, url }
}

const test = base.extend<{ served: Served }, { browser: Browser }>({
  browser: [async ({}, use) => {
    // Any Chromium: CI installs Playwright's (`playwright install chromium`); E2E_CHROMIUM names another.
    const browser = await chromium.launch({ executablePath: process.env.E2E_CHROMIUM || undefined })
    await use(browser)
    await browser.close()
  }, { scope: "worker" }],
  served: async ({ browser }, use, testInfo) => {
    const dir = mkdtempSync(path.join(tmpdir(), "underleaf-served-"))
    const file = path.join(dir, "paper.underleaf")
    writeDocument(file, "Served paper", [h(1, "A served document"), p("The first paragraph.")])
    const electron = createRequire(import.meta.url)("electron") as unknown as string
    const launcher = path.join(dir, "underleaf-app.sh")
    writeFileSync(launcher, `#!/bin/sh\nexec "${electron}" "${path.join(root, "apps/desktop")}" "$@"\n`)
    chmodSync(launcher, 0o755)
    const env = { UNDERLEAF_APP: launcher, UNDERLEAF_ENGINE: process.env.E2E_ENGINE ?? path.join(root, "target/debug/underleaf-mcp"), DISPLAY: "" }
    let { child, url } = await serve(file, env)
    const stop = () => { child.kill() }
    const start = async () => { child = (await serve(file, env, Number(new URL(url).port))).child }
    const context = await browser.newContext({ viewport: { width: 900, height: 800 }, acceptDownloads: true })
    const page = await context.newPage()
    const read = () => JSON.parse(readFileSync(file, "utf8")) as { title: string; content: Array<Record<string, unknown>> }
    const agentWrites = (markdown: string) => {
      const target = { kind: "local", path: path.basename(file) }
      const tool = (name: string, input: unknown) => execFileSync(cli, ["--root", dir, "tool", name, JSON.stringify(input)], { encoding: "utf8", env: { ...process.env, UNDERLEAF_CONFIG_DIR: dir } })
      const current = JSON.parse(tool("underleaf_read", { action: "document_read", target })) as { revision: unknown }
      const input = { action: "operations", target, expectedRevision: current.revision, operations: [{ name: "insertMarkdown", args: { markdown } }] }
      const result = JSON.parse(tool("underleaf_apply", input)) as { ok?: boolean; error?: unknown }
      if (result.ok === false) throw new Error(`The write failed: ${JSON.stringify(result.error)}`)
    }
    await page.goto(url)
    await expect(page.locator('[data-slate-editor="true"]')).toBeVisible({ timeout: 20_000 })
    await use({ dir, file, url, origin: new URL(url).origin, page, read, agentWrites, stop, start })
    if (testInfo.status !== testInfo.expectedStatus) await page.screenshot({ path: testInfo.outputPath("served.png") })
    await context.close()
    child.kill()
    rmSync(dir, { recursive: true, force: true })
  },
})

test("The editor opens in a plain browser, saves to the file and shows an agent's writes live", async ({ served }) => {
  const { page } = served
  await expect(page.locator(".ul-sheet")).toHaveAttribute("data-view", "continuous")
  await expect(page.locator("[data-page-sheet]")).toHaveCount(0)
  await expect(page.getByText("The first paragraph.")).toBeVisible()
  // A page in someone's browser: no Agent tab (the agent opened it) and no tour offer over the page.
  await expect(page.getByText("Hi, I’m Chipi!")).toHaveCount(0)

  await page.getByText("The first paragraph.").click()
  await page.keyboard.press("End")
  await page.keyboard.type(" Typed in the browser.")
  await expect.poll(() => served.read().content.map(textOf).join("\n"), { timeout: 10_000 }).toContain("The first paragraph. Typed in the browser.")

  served.agentWrites("An agent wrote this paragraph.")
  await expect(page.getByText("An agent wrote this paragraph.")).toBeVisible({ timeout: 10_000 })
  // The person's text stays and both are in the file.
  await expect(page.getByText("The first paragraph. Typed in the browser.")).toBeVisible()

  // Typing after the agent's write merges with it rather than losing it.
  await page.getByText("An agent wrote this paragraph.").click()
  await page.keyboard.press("End")
  await page.keyboard.type(" And the person added this.")
  await expect.poll(() => served.read().content.map(textOf).join("\n"), { timeout: 10_000 }).toContain("An agent wrote this paragraph. And the person added this.")
  served.agentWrites("A second write from the agent.")
  await expect(page.getByText("A second write from the agent.")).toBeVisible({ timeout: 10_000 })
  const text = served.read().content.map(textOf).join("\n")
  expect(text).toContain("The first paragraph. Typed in the browser.")
  expect(text).toContain("An agent wrote this paragraph. And the person added this.")
})

test("A reload keeps the page working, and the version history lists the writes", async ({ served }) => {
  const { page } = served
  served.agentWrites("Written before the reload.")
  await expect(page.getByText("Written before the reload.")).toBeVisible({ timeout: 10_000 })
  await page.reload()
  await expect(page.getByText("Written before the reload.")).toBeVisible({ timeout: 20_000 })
  served.agentWrites("Written after the reload.")
  await expect(page.getByText("Written after the reload.")).toBeVisible({ timeout: 10_000 })
  const versions = await page.evaluate(async (file) => {
    const bridge = (window as unknown as { __UNDERLEAF_APP__: { editor: { versions(path: string): Promise<unknown> } } }).__UNDERLEAF_APP__
    return JSON.stringify(await bridge.editor.versions(file))
  }, served.file)
  expect(versions).toContain("v")
})

test("Export prints the PDF through the app and the browser saves it", async ({ served }) => {
  test.setTimeout(150_000)
  const { page } = served
  await page.getByRole("button", { name: /download|export/i }).first().click()
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByText(/1 page/)).toBeVisible({ timeout: 90_000 })
  await expect(dialog.getByRole("img", { name: "First page" })).toBeVisible()
  const [download] = await Promise.all([page.waitForEvent("download"), dialog.getByRole("button", { name: /export pdf/i }).last().click()])
  expect(download.suggestedFilename()).toBe("Served paper.pdf")
  const pdf = readFileSync(await download.path()).toString("latin1")
  expect(pdf.startsWith("%PDF-")).toBe(true)
})

test("The server answers only its own page, with its key, for its own documents", async ({ served, browser }) => {
  const other = path.join(served.dir, "other.underleaf")
  writeDocument(other, "Not opened", [p("Private text.")])
  const call = (cmd: string, args: unknown, headers: Record<string, string>) => fetch(`${served.origin}/api/call/${cmd}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(args) })
  const key = new URL(served.url).searchParams.get("key")!

  // No key, a wrong key, another site's page, or a name that is not this server's (DNS rebinding).
  expect((await call("editor_open", { path: served.file }, {})).status).toBe(403)
  expect((await call("editor_open", { path: served.file }, { "x-underleaf-key": "wrong" })).status).toBe(403)
  expect((await call("editor_open", { path: served.file }, { "x-underleaf-key": key, origin: "https://example.com" })).status).toBe(403)
  const rebound = await new Promise<number>((resolve) => {
    const request = httpRequest(served.url, { headers: { host: "attacker.example" } }, (response) => resolve(response.statusCode ?? 0))
    request.end()
  })
  expect(rebound).toBe(403)
  // The page's own address without its key is refused too.
  const stranger = await browser.newPage()
  const response = await stranger.goto(served.url.replace(/\?key=.*/, ""))
  expect(response?.status()).toBe(403)
  await stranger.close()

  // With the key: only the document opened here, and only the editor's commands.
  const own = await (await call("editor_open", { path: served.file }, { "x-underleaf-key": key })).json()
  expect(own.ok.document.title).toBe("Served paper")
  const elsewhere = await (await call("editor_open", { path: other }, { "x-underleaf-key": key })).json()
  expect(String(elsewhere.err)).toContain("Only the documents opened")
  const library = await (await call("library_list", {}, { "x-underleaf-key": key })).json()
  expect(String(library.err)).toContain("not available")
  const agents = await (await call("agents_run", { request: {} }, { "x-underleaf-key": key })).json()
  expect(String(agents.err)).toContain("not available")
})

test("Images beside the document show, and a pasted image is saved beside it", async ({ served }) => {
  const { page } = served
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64")
  const uploaded = await page.evaluate(async ({ file, bytes }) => {
    const bridge = (window as unknown as { __UNDERLEAF_APP__: { editor: { upload(path: string, key: string, type: string, bytes: ArrayBuffer): Promise<{ url: string }> } } }).__UNDERLEAF_APP__
    return bridge.editor.upload(file, "dot.png", "image/png", new Uint8Array(bytes).buffer)
  }, { file: served.file, bytes: [...png] })
  expect(uploaded.url).toContain("paper.assets/")
  const image = await page.request.get(new URL(uploaded.url, page.url()).toString())
  expect(image.status()).toBe(200)
  expect(image.headers()["content-type"]).toBe("image/png")
  // Outside the document's folder is never served.
  expect((await page.request.get(`${served.origin}/live/..%2F..%2Fetc%2Fpasswd/x`)).status()).toBe(404)
})

test("A deleted file is written back, and a page outlives a restart of the server", async ({ served }) => {
  const { page, file } = served
  rmSync(file)
  await page.getByText("The first paragraph.").click()
  await page.keyboard.press("End")
  await page.keyboard.type(" Typed after the delete.")
  await expect.poll(() => { try { return readFileSync(file, "utf8").includes("Typed after the delete.") } catch { return false } }, { timeout: 10_000 }).toBe(true)

  // The server stops: the page says it is reconnecting, keeps the edits, and saves them once it is back.
  served.stop()
  await page.keyboard.type(" Typed while it was down.")
  await expect(page.getByRole("status").filter({ hasText: "Reconnecting to Underleaf" })).toBeVisible({ timeout: 10_000 })
  await expect(page.locator("[data-sonner-toast]")).toHaveCount(0)
  await served.start()
  await expect.poll(() => readFileSync(file, "utf8").includes("Typed while it was down."), { timeout: 20_000 }).toBe(true)
  await expect(page.getByRole("status").filter({ hasText: "Reconnecting to Underleaf" })).toHaveCount(0)
})

test("Review opens the same decisions as the header and can undo one applied edit", async ({ served }) => {
  const { page } = served
  served.agentWrites("First addition.\n\nSecond addition.")
  const navigation = page.getByRole("complementary", { name: "Review changes" })
  await navigation.getByRole("button", { name: "Next change" }).click()
  await navigation.getByRole("button", { name: /Review/ }).click()
  const review = page.getByRole("dialog").filter({ hasText: "Comments and changes" })
  await expect(review).toContainText("Second addition.")
  await expect(review).not.toContainText("{#")
  await review.getByRole("button", { name: "Undo edit" }).click()
  await expect(review).toContainText("First addition.")
  await page.keyboard.press("Escape")
  await page.getByRole("button", { name: /Comments and changes/ }).click()
  await review.getByRole("button", { name: "Keep edit" }).click()
  await expect(review.getByRole("button", { name: "Keep edit" })).toBeHidden()
  const text = served.read().content.map(textOf).join(" ")
  expect(text).toContain("First addition.")
  expect(text).not.toContain("Second addition.")
})
