import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer, type Server } from "node:http"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { _electron, expect, test, type ElectronApplication, type Page } from "@playwright/test"

/*
 * The updater end to end, against a release server of the test's own: the app checks, downloads a
 * new version in slow pieces (its progress shows in Settings, the window's corner and the Dock or
 * taskbar), and offers it with what is new. The app is its own launch: the shared one has updates off.
 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const electronPath = createRequire(import.meta.url)("electron") as unknown as string
const bundle = process.platform === "darwin" ? "Underleaf.app" : "Underleaf"
const executable = process.platform === "darwin"
  ? path.join("Contents", "MacOS", path.basename(electronPath))
  : process.platform === "linux" ? "underleaf-desktop" : path.basename(electronPath)
const NEW = "9.9.9"
const NOTES = ["Faster pages in long documents", "A calmer updater"]

let server: Server
let base = ""
let work = ""
let pace = 0

test.beforeAll(async () => {
  work = mkdtempSync(path.join(tmpdir(), "underleaf-update-"))
  // The updater looks for the running Electron executable inside the platform's install layout.
  const install = path.join(work, "install", bundle)
  mkdirSync(install, { recursive: true })
  const pack = path.join(work, "pack", bundle)
  mkdirSync(path.dirname(path.join(pack, executable)), { recursive: true })
  writeFileSync(path.join(pack, executable), "#!/bin/sh\n")
  // Random bytes, so the archive is big enough to arrive in many pieces.
  writeFileSync(path.join(pack, "payload.bin"), Buffer.from(Array.from({ length: 3_000_000 }, () => Math.floor(Math.random() * 256))))
  const asset = `underleaf-desktop-${process.platform}-${process.arch}.${process.platform === "win32" ? "zip" : "tar.gz"}`
  const archive = path.join(work, asset)
  execFileSync("tar", [process.platform === "win32" ? "-caf" : "-czf", archive, "-C", path.join(work, "pack"), bundle])
  const bytes = readFileSync(archive)
  const sums = `${createHash("sha256").update(bytes).digest("hex")}  ${asset}\n`
  server = createServer((request, response) => {
    const url = request.url ?? ""
    if (url === "/latest") {
      response.setHeader("content-type", "application/json")
      response.end(JSON.stringify({ tag_name: `v${NEW}`, body: NOTES.map((note) => `- ${note}`).join("\n") }))
    } else if (url === `/download/v${NEW}/SHA256SUMS`) {
      response.end(sums)
    } else if (url === `/download/v${NEW}/${asset}`) {
      response.setHeader("content-length", String(bytes.length))
      let at = 0
      const step = 64 * 1024
      const send = () => {
        if (at >= bytes.length) return response.end()
        response.write(bytes.subarray(at, at + step))
        at += step
        setTimeout(send, pace)
      }
      send()
    } else {
      response.statusCode = 404
      response.end()
    }
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const address = server.address()
  base = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`
})

test.afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()))
  rmSync(work, { recursive: true, force: true })
})

async function launch(userData: string): Promise<{ app: ElectronApplication; page: Page }> {
  const app = await _electron.launch({
    executablePath: electronPath,
    args: [path.join(root, "apps/desktop")],
    env: {
      ...process.env,
      UNDERLEAF_PAGES: process.env.E2E_PAGES ?? path.join(root, "dist"),
      UNDERLEAF_ENGINE: process.env.E2E_ENGINE ?? path.join(root, "target/debug/underleaf-mcp"),
      UNDERLEAF_USER_DATA: userData,
      UNDERLEAF_NO_MARKETPLACE: "1",
      DO_NOT_TRACK: "1",
      UNDERLEAF_UPDATE_ROOT: path.join(work, "install", bundle),
      UNDERLEAF_LATEST_RELEASE_URL: `${base}/latest`,
      UNDERLEAF_RELEASES_URL: `${base}/download`,
    },
  })
  const page = await app.firstWindow()
  await page.waitForLoadState("domcontentloaded")
  await page.evaluate(() => localStorage.setItem("underleaf-welcome", JSON.stringify({ state: { done: true }, version: 0 })))
  return { app, page }
}

test("a new version downloads with its progress shown, then is offered with what is new", async () => {
  test.setTimeout(120_000)
  const userData = mkdtempSync(path.join(tmpdir(), "underleaf-e2e-"))
  const { app, page } = await launch(userData)
  try {
    // Every bar the system draws for the download (the Dock icon, the taskbar button), as numbers.
    await app.evaluate(({ BrowserWindow }) => {
      const seen: number[] = []
      ;(globalThis as { __bars?: number[] }).__bars = seen
      const original = BrowserWindow.prototype.setProgressBar
      BrowserWindow.prototype.setProgressBar = function (this: Electron.BrowserWindow, value: number, options?: Electron.ProgressBarOptions) {
        seen.push(value)
        return original.call(this, value, options)
      }
    })
    pace = 40
    await page.goto("underleaf://localhost/settings?section=about")
    await page.getByRole("button", { name: "Check for Updates" }).click()
    const bar = page.getByRole("progressbar", { name: "Update download" })
    await expect(bar).toBeVisible()
    const values: number[] = []
    await expect.poll(async () => {
      const value = Number(await bar.getAttribute("aria-valuenow").catch(() => null))
      if (Number.isFinite(value)) values.push(value)
      return values.some((v) => v > 0 && v < 100)
    }, { timeout: 30_000 }).toBe(true)
    await expect(page.getByText(new RegExp(`Downloading Underleaf ${NEW} · .* of .* · \\d+%`))).toBeVisible()
    // Ready: what is new, and Restart Now.
    const card = page.getByRole("region", { name: "Underleaf and updates" })
    await expect(card.getByText(`Underleaf ${NEW} is ready`)).toBeVisible({ timeout: 30_000 })
    for (const note of NOTES) await expect(card.getByRole("list", { name: "What’s new" }).getByText(note)).toBeVisible()
    await expect(card.getByRole("button", { name: "Restart Now" })).toBeVisible()
    const bars = await app.evaluate(() => (globalThis as { __bars?: number[] }).__bars ?? [])
    expect(bars.some((value) => value > 0 && value < 1), "the Dock or taskbar showed the download").toBe(true)
    expect(bars.at(-1), "and cleared it after").toBe(-1)
    // The staged copy is beside the install, unpacked.
    expect(readFileSync(path.join(work, "install", ".underleaf-update", bundle, executable), "utf8")).toContain("#!/bin/sh")

    // The Open screen's corner offers it; its card has Later.
    await page.goto("underleaf://localhost/")
    const update = page.getByRole("button", { name: "Restart to Update" })
    await expect(update).toBeVisible()
    await update.click()
    const popup = page.getByLabel("Update ready")
    await expect(popup.getByText(NOTES[0]!)).toBeVisible()
    await popup.getByRole("button", { name: "Later" }).click()
    await expect(popup).toBeHidden()
    await expect(update).toBeVisible()
  } finally {
    await app.close().catch(() => undefined)
    rmSync(userData, { recursive: true, force: true })
  }
})

test("after an update the first window says so once", async () => {
  const userData = mkdtempSync(path.join(tmpdir(), "underleaf-e2e-"))
  mkdirSync(path.join(userData, "chromium"), { recursive: true })
  writeFileSync(path.join(userData, "chromium", "app-prefs.json"), JSON.stringify({ lastVersion: "0.0.0-old" }))
  const { app, page } = await launch(userData)
  try {
    const current = await app.evaluate(({ app }) => app.getVersion())
    await expect(page.getByText(`Underleaf is now ${current}`)).toBeVisible()
    await expect(page.getByText("Updated from 0.0.0-old.")).toBeVisible()
    expect(JSON.parse(readFileSync(path.join(userData, "chromium", "app-prefs.json"), "utf8")).lastVersion).toBe(current)
    await page.reload()
    await page.waitForTimeout(1500)
    await expect(page.getByText(`Underleaf is now ${current}`)).toHaveCount(0)
  } finally {
    await app.close().catch(() => undefined)
    rmSync(userData, { recursive: true, force: true })
  }
})
