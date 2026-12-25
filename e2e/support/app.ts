import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { _electron, test as base, expect, type ElectronApplication, type Locator, type Page } from "@playwright/test"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const electronPath = createRequire(import.meta.url)("electron") as unknown as string
const enginePath = process.env.E2E_ENGINE ?? path.join(root, "target/debug/underleaf-mcp")

/** A top-level block as written in a fixture: any Plate node; an id is added when missing. */
export type Node = Record<string, unknown> & { type: string; children?: unknown[] }

export interface DocumentSpec {
  title?: string
  content: Node[]
  publishing?: Record<string, unknown>
}

let counter = 0
const newId = () => `b${Date.now().toString(36)}${(counter++).toString(36)}`

/** Gives every element in the tree an id, as the editor's schema requires. */
export function withIds(nodes: unknown[]): unknown[] {
  return nodes.map((node) => {
    if (!node || typeof node !== "object" || "text" in (node as object)) return node
    const element = node as Node
    return { id: newId(), ...element, children: element.children ? withIds(element.children) : [{ text: "" }] }
  })
}

export const p = (text: string, extra: Record<string, unknown> = {}): Node => ({ type: "p", ...extra, children: [{ text }] })
export const h = (level: 1 | 2 | 3, text: string): Node => ({ type: `h${level}`, children: [{ text }] })

/** What the page saved, as the file on disk holds it. */
export interface SavedDocument {
  title: string
  content: Array<Node & { id: string }>
  publishing: Record<string, unknown>
}

/** Plain text of a node tree, as Slate's Node.string reads it. */
export function textOf(node: unknown): string {
  if (!node || typeof node !== "object") return ""
  if ("text" in (node as object)) return String((node as { text: unknown }).text)
  return ((node as { children?: unknown[] }).children ?? []).map(textOf).join("")
}

/** Errors the page throws or logs fail the test; these are the known harmless ones. */
const IGNORED_ERRORS = [/ResizeObserver loop/, /Failed to load resource/, /posthog/i]

export class App {
  readonly errors: string[] = []
  /** Where the app saves PDFs in tests (no Save panel). */
  pdfDir = ""
  path = ""

  private readonly onError = (error: Error) => { if (process.env.E2E_STACKS) console.log(error.stack); this.errors.push(`pageerror: ${error.message}`) }
  private readonly onConsole = (message: { type(): string; text(): string }) => {
    if (message.type() !== "error") return
    const text = message.text()
    if (!IGNORED_ERRORS.some((pattern) => pattern.test(text))) this.errors.push(`console: ${text}`)
  }

  constructor(readonly page: Page, private readonly dir: string) {
    page.on("pageerror", this.onError)
    page.on("console", this.onConsole)
  }

  dispose(): void {
    this.page.off("pageerror", this.onError)
    this.page.off("console", this.onConsole)
  }

  /** The editor's text box. */
  get editor(): Locator {
    return this.page.locator('[data-slate-editor="true"][aria-label="Document editor"]')
  }

  /** Writes the document to a file of its own and opens it as the app opens a document window. */
  async open(spec: DocumentSpec | Node[], name = "doc.underleaf", view?: "pages" | "continuous"): Promise<void> {
    const doc = Array.isArray(spec) ? { content: spec } : spec
    this.path = `${this.dir}/${name}`
    const now = new Date().toISOString()
    const file = {
      version: 2,
      schemaRevision: 2,
      id: crypto.randomUUID(),
      title: doc.title ?? "Test document",
      content: withIds(doc.content),
      variables: [],
      publishing: doc.publishing ?? {},
      createdAt: now,
      updatedAt: now,
    }
    writeFileSync(this.path, JSON.stringify(file, null, 2))
    await this.page.goto(`underleaf://localhost/live/${encodeURIComponent(`file:${this.path}`)}${view ? `?view=${view}` : ""}`)
    await expect(this.editor).toBeVisible()
    if (process.env.E2E_STACKS) await this.page.evaluate(() => { (Error as unknown as { stackTraceLimit: number }).stackTraceLimit = 80 }).catch(() => undefined)
    if (view === "pages") await this.page.locator('[data-page-sheet="1"]').waitFor()
    await this.idle()
  }

  /** Opens with print layout for tests that inspect the page geometry. */
  openPages(spec: DocumentSpec | Node[], name?: string): Promise<void> {
    return this.open(spec, name, "pages")
  }

  /** Waits until the page has sent nothing to the engine for `quietMs` (layouts and saves are done). */
  async idle(quietMs = 400): Promise<void> {
    let last = ""
    let since = Date.now()
    const started = Date.now()
    for (;;) {
      if (process.env.E2E_SLOW_IDLE && Date.now() - started > 3000 && Date.now() - started < 3100) console.warn(`busy page: ${await this.churn()}`)
      if (Date.now() - started > 20_000) throw new Error(`The page never went quiet: ${await this.churn()}`)
      const count = `${await this.page.evaluate(() => document.body.innerHTML.length)}:${this.path ? this.mtime() : 0}`
      if (count !== last) {
        last = count
        since = Date.now()
      } else if (Date.now() - since >= quietMs) {
        if (process.env.E2E_SLOW_IDLE && Date.now() - started > 3000) console.warn(`slow idle ${Date.now() - started} ms`)
        return
      }
      await this.page.waitForTimeout(50)
    }
  }

  /** What the page keeps changing, for a page that never goes quiet. */
  async churn(): Promise<string> {
    return this.page.evaluate(
      () =>
        new Promise<string>((resolve) => {
          const seen = new Map<string, number>()
          const describe = (node: Node | null): string => {
            const el = node instanceof Element ? node : node?.parentElement
            if (!el) return "?"
            const parts: string[] = []
            for (let at: Element | null = el; at && parts.length < 4; at = at.parentElement) {
              const label = at.getAttribute("aria-label") ?? at.getAttribute("data-slot") ?? at.getAttribute("data-block-id")
              parts.push(`${at.tagName.toLowerCase()}${label ? `[${label}]` : ""}.${String(at.className).slice(0, 40)}`)
            }
            return parts.join(" < ")
          }
          const observer = new MutationObserver((records) => {
            for (const record of records) {
              const key = `${record.type}${record.attributeName ? `:${record.attributeName}` : ""} ${describe(record.target)}`
              seen.set(key, (seen.get(key) ?? 0) + 1)
            }
          })
          observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true })
          setTimeout(() => {
            observer.disconnect()
            resolve([...seen].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, n]) => `${n}× ${k}`).join(" | ") || "no mutations (file mtime changing?)")
          }, 1000)
        }),
    )
  }

  /** The document as saved to disk, once the editor's autosave has caught up. */
  async saved(): Promise<SavedDocument> {
    await this.idle(700)
    let previous = ""
    for (let attempt = 0; attempt < 40; attempt++) {
      const text = readFileSync(this.path, "utf8")
      if (text === previous) return JSON.parse(text) as SavedDocument
      previous = text
      await this.page.waitForTimeout(150)
    }
    throw new Error("The file never settled")
  }

  /** Modification time of the file, to tell whether anything was written. */
  mtime(): number {
    return statSync(this.path).mtimeMs
  }

  /** Top-level blocks on the page, in order: type from the saved file is not needed for text checks. */
  async blockTexts(): Promise<string[]> {
    return this.editor.evaluate((editor) =>
      [...editor.querySelectorAll(":scope > div [data-block-id]")]
        .filter((el) => el.parentElement?.closest("[data-block-id]") === null)
        .map((el) => (el as HTMLElement).innerText.replace(/​|﻿/g, "").trim()),
    )
  }

  /** The top-level block element with this id. */
  block(id: string): Locator {
    return this.editor.locator(`[data-block-id="${id}"]`).first()
  }

  /**
   * Where the caret is and whether a person can see it: the editor has focus, the selection is
   * collapsed inside it, the caret has a box of real height on screen, nothing covers that spot,
   * and the caret color isn't transparent.
   */
  async caret(): Promise<{ visible: boolean; reason: string; blockId: string | null; text: string; offset: number }> {
    return this.page.evaluate(() => {
      const editor = document.querySelector('[data-slate-editor="true"][aria-label="Document editor"]') as HTMLElement | null
      const selection = window.getSelection()
      const none = (reason: string) => ({ visible: false, reason, blockId: null, text: "", offset: -1 })
      if (!editor || !selection || selection.rangeCount === 0) return none("no selection")
      if (!editor.contains(document.activeElement) && document.activeElement !== editor) return none(`focus is on ${document.activeElement?.tagName}`)
      const range = selection.getRangeAt(0)
      if (!editor.contains(range.startContainer)) return none("selection outside the editor")
      const anchor = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement
      const block = anchor?.closest("[data-block-id]") as HTMLElement | null
      let top = block
      while (top?.parentElement?.closest("[data-block-id]")) top = top.parentElement.closest("[data-block-id]") as HTMLElement
      let rect = range.getClientRects()[0] ?? range.getBoundingClientRect()
      if (!rect || rect.height === 0) {
        // An empty line has no text box; the caret sits at its element's box.
        const holder = (range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement) as HTMLElement
        rect = holder.getBoundingClientRect()
      }
      const info = { blockId: top?.getAttribute("data-block-id") ?? null, text: block?.innerText ?? "", offset: range.startOffset }
      if (!selection.isCollapsed) return { visible: false, reason: "selection is not collapsed", ...info }
      if (rect.height < 4) return { visible: false, reason: `caret box is ${rect.height}px tall`, ...info }
      if (rect.bottom < 0 || rect.top > innerHeight || rect.left < 0 || rect.left > innerWidth) return { visible: false, reason: `caret is off screen at ${Math.round(rect.left)},${Math.round(rect.top)}`, ...info }
      const x = Math.min(Math.max(rect.left + 1, 0), innerWidth - 1)
      const y = rect.top + rect.height / 2
      const hit = document.elementFromPoint(x, y)
      if (hit && !editor.contains(hit) && !hit.contains(editor)) return { visible: false, reason: `covered by ${hit.tagName}.${(hit as HTMLElement).className}`.slice(0, 160), ...info }
      const color = getComputedStyle(anchor ?? editor).caretColor
      if (color === "transparent" || /rgba\(.*,\s*0\)$/.test(color)) return { visible: false, reason: `caret color is ${color}`, ...info }
      return { visible: true, reason: "", ...info }
    })
  }

  async expectCaretVisible(where?: string): Promise<void> {
    // Within a few frames, as a person would see it: focus can come back a frame after a menu closes.
    let caret = await this.caret()
    for (let tries = 0; !caret.visible && tries < 10; tries++) {
      await this.page.waitForTimeout(50)
      caret = await this.caret()
    }
    expect(caret.visible, `caret should be visible${where ? ` ${where}` : ""}: ${caret.reason}`).toBe(true)
  }

  /** Puts the caret at the end of a block's text by clicking just right of its last character. */
  async clickEndOf(id: string): Promise<void> {
    const point = await this.block(id).evaluate((el) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      let last: Text | null = null
      for (let node = walker.nextNode(); node; node = walker.nextNode()) if ((node as Text).data.replace(/[​﻿]/g, "").length) last = node as Text
      if (!last) {
        const r = el.getBoundingClientRect()
        return { x: r.left + 4, y: r.top + r.height / 2 }
      }
      const range = document.createRange()
      range.setStart(last, last.data.length - 1)
      range.setEnd(last, last.data.length)
      const r = range.getBoundingClientRect()
      return { x: r.right + 1, y: r.top + r.height / 2 }
    })
    await this.page.mouse.click(point.x, point.y)
    // A person never presses a key within a few milliseconds of a click; give the click's caret a moment.
    await this.page.waitForTimeout(120)
  }

  /** Opens the slash menu at the caret, filters it and picks the first match. */
  /** Presses a key many times over, such as Undo past the start of the history, where the extra presses do nothing. */
  async pressTimes(key: string, times: number): Promise<void> {
    for (let i = 0; i < times; i++) {
      await this.page.keyboard.press(key)
      await this.page.waitForTimeout(30)
    }
  }

  async slash(filter: string): Promise<void> {
    await this.page.keyboard.type("/")
    await this.page.keyboard.type(filter, { delay: 10 })
    await expect(this.page.getByRole("option").first()).toBeVisible()
    await this.page.keyboard.press("Enter")
  }

  /** Fails when the page threw or logged an error. */
  expectNoErrors(): void {
    expect(this.errors, "the page reported errors").toEqual([])
  }
}

/** A page that has opened this many documents has grown by hundreds of megabytes and slows down. */
const TESTS_PER_APP = 30

interface Running { app: ElectronApplication; page: Page; pdfDir: string; close: () => Promise<void> }

async function launch(): Promise<Running> {
  const userData = mkdtempSync(path.join(tmpdir(), "underleaf-e2e-"))
  const seed = path.join(userData, "seed.underleaf")
  const pdfDir = path.join(userData, "pdfs")
  mkdirSync(pdfDir)
  writeFileSync(seed, JSON.stringify({ version: 2, schemaRevision: 2, id: crypto.randomUUID(), title: "Seed", content: [{ id: "seed", type: "p", children: [{ text: "" }] }], variables: [], publishing: {}, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }))
  const app = await _electron.launch({
    executablePath: electronPath,
    args: [path.join(root, "apps/desktop")],
    env: {
      ...process.env,
      // A stand-in `claude` (support/bin) comes first on PATH, so the agent tests run a whole turn without an account.
      PATH: `${path.join(root, "e2e/support/bin")}${path.delimiter}${process.env.PATH ?? ""}`,
      UNDERLEAF_PAGES: process.env.E2E_PAGES ?? path.join(root, "dist"),
      UNDERLEAF_ENGINE: enginePath,
      UNDERLEAF_USER_DATA: userData,
      UNDERLEAF_OPEN: seed,
      UNDERLEAF_NO_MARKETPLACE: "1",
      UNDERLEAF_NO_AUTO_UPDATE: "1",
      DO_NOT_TRACK: "1",
      UNDERLEAF_SAVE_DIR: pdfDir,
    },
  })
  const page = await app.firstWindow()
  await page.waitForLoadState("domcontentloaded")
  // No tour card over the page, as for someone who has seen it.
  await page.evaluate(() => localStorage.setItem("underleaf-onboarding", JSON.stringify({ status: "dismissed", finished: [] })))
  const close = async () => {
    // Closing must not hang the run; if the app does not quit in time, end its process.
    const closed = await Promise.race([app.close().then(() => true, () => true), new Promise<boolean>((done) => setTimeout(() => done(false), 15_000))])
    if (!closed) app.process().kill("SIGKILL")
    rmSync(userData, { recursive: true, force: true })
  }
  return { app, page, pdfDir, close }
}

/**
 * One Underleaf app per worker (started again every TESTS_PER_APP tests), launched as people run it (the built pages from `dist`,
 * the engine beside it); each test opens its own document in the app's editor window.
 */
export const test = base.extend<{ electron: Running; app: App; page: Page }, { apps: { next: () => Promise<Running> } }>({
  apps: [
    async ({}, use) => {
      let running: Running | undefined
      let tests = 0
      await use({
        next: async () => {
          if (running && ++tests > TESTS_PER_APP) {
            await running.close()
            running = undefined
          }
          if (!running) { running = await launch(); tests = 1 }
          return running
        },
      })
      await running?.close()
    },
    { scope: "worker" },
  ],
  electron: async ({ apps }, use) => {
    await use(await apps.next())
  },
  page: async ({ electron }, use) => {
    await use(electron.page)
  },
  app: async ({ electron }, use, testInfo) => {
    const app = new App(electron.page, testInfo.outputDir)
    app.pdfDir = electron.pdfDir
    mkdirSync(testInfo.outputDir, { recursive: true })
    await use(app)
    app.dispose()
    app.expectNoErrors()
  },
})

export { expect }
