/**
 * The platform pieces that can be checked on Linux in CI: documents coming back after a restart, a
 * document file opened where it is, the desktop file and MIME types, the system accent pushed into the
 * pages, and the Windows title bar layout (caption buttons over the header), which Electron also draws
 * on Linux when asked. macOS (Quick Look, Spotlight) and Windows (thumbnails, registry) have their own
 * checks in the desktop workflow.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { _electron, expect, test, type ElectronApplication, type Page } from "@playwright/test"
import { parsePortalAccent, hex6 } from "../../apps/desktop/src/system-colors"
import { desktopEntry, MIME_XML, THUMBNAIL_CLSID, windowsRegistry } from "../../apps/desktop/src/file-types"
import { jumpList } from "../../apps/desktop/src/recent"
import { documentPath } from "../../apps/desktop/src/session"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const electronPath = createRequire(import.meta.url)("electron") as unknown as string
const enginePath = process.env.E2E_ENGINE ?? path.join(root, "target/debug/underleaf-mcp")

function writeDocument(file: string, title: string, text: string): void {
  const now = new Date().toISOString()
  writeFileSync(file, JSON.stringify({ version: 2, schemaRevision: 2, id: crypto.randomUUID(), title, content: [{ id: `p${Math.random().toString(36).slice(2)}`, type: "p", children: [{ text }] }], variables: [], publishing: {}, createdAt: now, updatedAt: now }))
}

/** Starts the app as a person does (no document named), with `env` added. */
async function launch(userData: string, env: Record<string, string> = {}, args: string[] = []): Promise<ElectronApplication> {
  return _electron.launch({
    executablePath: electronPath,
    args: [path.join(root, "apps/desktop"), ...args],
    env: {
      ...process.env,
      UNDERLEAF_PAGES: process.env.E2E_PAGES ?? path.join(root, "dist"),
      UNDERLEAF_ENGINE: enginePath,
      UNDERLEAF_USER_DATA: userData,
      UNDERLEAF_CONFIG_DIR: path.join(userData, "config"),
      UNDERLEAF_NO_MARKETPLACE: "1",
      UNDERLEAF_NO_AUTO_UPDATE: "1",
      UNDERLEAF_LINUX_ACCENT: "3584e4",
      DO_NOT_TRACK: "1",
      ...env,
    },
  })
}

/** The first window whose address is an editor's. */
async function editorWindow(app: ElectronApplication): Promise<Page> {
  for (let tries = 0; tries < 100; tries++) {
    const page = app.windows().find((w) => w.url().includes("/live/"))
    if (page) {
      await page.locator('[data-slate-editor="true"]').first().waitFor()
      return page
    }
    await new Promise((done) => setTimeout(done, 100))
  }
  throw new Error(`No editor window: ${app.windows().map((w) => w.url()).join(", ")}`)
}

async function quit(app: ElectronApplication): Promise<void> {
  const closed = await Promise.race([app.close().then(() => true, () => true), new Promise<boolean>((done) => setTimeout(() => done(false), 15_000))])
  if (!closed) app.process().kill("SIGKILL")
}

let dir = ""
test.beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "underleaf-native-"))
})
test.afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

test("the documents open at quit come back at the next start", async () => {
  const userData = path.join(dir, "user")
  const file = path.join(dir, "Restored.underleaf")
  writeDocument(file, "Restored", "Still here after a restart")
  // First start: the file is opened as Finder or a file manager would hand it over.
  let app = await launch(userData, {}, [file])
  let page = await editorWindow(app)
  await expect(page.getByText("Still here after a restart")).toBeVisible()
  expect(documentPath(page.url())).toBe(file)
  await quit(app)
  const saved = JSON.parse(readFileSync(path.join(userData, "chromium", "open-documents.json"), "utf8")) as { documents: Array<{ url: string }> }
  expect(saved.documents.map((doc) => documentPath(doc.url))).toEqual([file])

  // Second start, nothing named: the same document, not the Open window.
  app = await launch(userData)
  page = await editorWindow(app)
  await expect(page.getByText("Still here after a restart")).toBeVisible()
  await quit(app)
})

test("a document file opens where it is, and edits go to that file", async () => {
  const userData = path.join(dir, "user")
  const file = path.join(dir, "In place.underleaf")
  writeDocument(file, "In place", "Original")
  const app = await launch(userData, { UNDERLEAF_NO_RESTORE: "1" }, [file])
  const page = await editorWindow(app)
  await page.getByText("Original").click()
  await page.keyboard.press("End")
  await page.keyboard.type(" and edited")
  await expect.poll(() => readFileSync(file, "utf8"), { timeout: 10_000 }).toContain("Original and edited")
  // Nothing was copied into the library.
  const library = path.join(userData, "Documents")
  const copies = existsSync(library) ? readdirSync(library).filter((name) => name.endsWith(".underleaf")) : []
  expect(copies).toEqual([])
  await quit(app)
})

test("the system accent reaches the page", async () => {
  const app = await launch(path.join(dir, "user"), { UNDERLEAF_NO_RESTORE: "1" })
  const page = await app.firstWindow()
  await page.waitForLoadState("domcontentloaded")
  await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue("--os-accent"))).toBe("#3584e4")
  await quit(app)
})

test("Linux: the app writes its desktop file and MIME types", async () => {
  const data = path.join(dir, "share")
  mkdirSync(data)
  const app = await launch(path.join(dir, "user"), { UNDERLEAF_NO_RESTORE: "1", UNDERLEAF_REGISTER_FILE_TYPES: "1", XDG_DATA_HOME: data })
  await app.firstWindow()
  const desktop = path.join(data, "applications", "underleaf.desktop")
  await expect.poll(() => existsSync(desktop), { timeout: 15_000 }).toBe(true)
  const entry = readFileSync(desktop, "utf8")
  expect(entry).toContain("MimeType=application/vnd.underleaf+json;application/vnd.underleaf+zip;")
  expect(entry).toMatch(/^Exec=".+" %F$/m)
  expect(entry).toContain("[Desktop Action new-document]")
  const mime = readFileSync(path.join(data, "mime", "packages", "underleaf.xml"), "utf8")
  expect(mime).toContain('<glob pattern="*.underleaf"/>')
  expect(mime).toContain('<glob pattern="*.uleaf"/>')
  await quit(app)
})

test("Windows title bar: the header keeps clear of the caption buttons and has the app menu", async () => {
  const file = path.join(dir, "Title bar.underleaf")
  writeDocument(file, "Title bar", "Text")
  const app = await launch(path.join(dir, "user"), { UNDERLEAF_TITLEBAR_OVERLAY: "1", UNDERLEAF_NO_RESTORE: "1" }, [file])
  const page = await editorWindow(app)
  await expect(page.locator("html.win-app")).toHaveCount(1)
  const menu = page.getByRole("button", { name: "Menu", exact: true })
  await expect(menu).toBeVisible()
  const inset = await page.evaluate(() => {
    const area = (navigator as Navigator & { windowControlsOverlay?: { getTitlebarAreaRect(): DOMRect } }).windowControlsOverlay?.getTitlebarAreaRect()
    return { right: area && area.width > 0 ? area.x + area.width : innerWidth - 138, width: innerWidth }
  })
  for (const name of ["Download", "Side panel"]) {
    const box = await page.getByRole("button", { name, exact: true }).boundingBox()
    expect(box, name).toBeTruthy()
    expect(box!.x + box!.width, `${name} is left of the caption buttons`).toBeLessThanOrEqual(inset.right + 1)
  }
  await page.screenshot({ path: test.info().outputPath("windows-title-bar.png") })
  await quit(app)
})

test("platform helpers", () => {
  expect(parsePortalAccent("(<(0.20784, 0.51765, 0.89412)>,)")).toBe("3584e4")
  expect(parsePortalAccent("(<(-1.0, -1.0, -1.0)>,)")).toBeNull()
  expect(parsePortalAccent("")).toBeNull()
  expect(hex6("#0A84FFFF")).toBe("0a84ff")
  expect(hex6("nope")).toBeNull()

  const entry = desktopEntry("/opt/Under leaf/underleaf-desktop")
  expect(entry).toContain('Exec="/opt/Under leaf/underleaf-desktop" %F')
  expect(MIME_XML).toContain("application/vnd.underleaf+json")

  const rows = windowsRegistry("C:\\Apps\\Underleaf\\Underleaf.exe", "C:\\Apps\\Underleaf\\UnderleafThumbnails.dll")
  const flat = rows.map((row) => row.join(" "))
  expect(flat).toContain(`add HKCU\\Software\\Classes\\.underleaf\\ShellEx\\{e357fccd-a995-4576-b01f-234630154e96} /ve /d ${THUMBNAIL_CLSID} /f`)
  expect(flat.some((row) => row.includes("Underleaf.Document\\shell\\open\\command") && row.includes('"C:\\Apps\\Underleaf\\Underleaf.exe" "%1"'))).toBe(true)
  expect(windowsRegistry("C:\\U.exe", null).some((row) => row.join(" ").includes("CLSID"))).toBe(false)

  const list = jumpList([{ path: "/docs/Essay.underleaf", title: "Essay" }, { path: "relative.underleaf", title: "Skipped" }], "C:\\U.exe")
  expect(list[0]!.items![0]).toMatchObject({ title: "New Document", args: "--new-document" })
  expect(list[1]).toMatchObject({ type: "custom", name: "Recent" })
  expect(list[1]!.items).toHaveLength(1)
  expect(list[1]!.items![0]).toMatchObject({ title: "Essay", args: '"/docs/Essay.underleaf"' })

  expect(documentPath(`underleaf://localhost/live/${encodeURIComponent("file:/a b/c.underleaf")}`)).toBe("/a b/c.underleaf")
  expect(documentPath("underleaf://localhost/settings")).toBeNull()
})
