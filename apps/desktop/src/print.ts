/**
 * PDFs come from Chromium printing the editor's own pages. The document is opened read-only in a
 * hidden window in print mode (`?print=<token>`: no desk gap, no zoom, no controls; see
 * src/lib/print-mode.ts), and once its pages are laid out the window prints at the paper's size
 * with no margins, so each sheet of the page view becomes one page of the PDF.
 */
import { randomUUID } from "node:crypto"
import { writeFile } from "node:fs/promises"
import path from "node:path"
import { app, BrowserWindow, dialog } from "electron"
import { documentUrl, servePrintFolder } from "./protocol"

export interface PrintRequest {
  previewPage?: number
  title: string
  /** `{title, content, publishing, variables}`, as the editor has it now. */
  document: Record<string, unknown>
  /** The open file, so images stored beside it resolve. */
  documentPath: string
}

interface PrintJob {
  request: PrintRequest
  pdf?: Buffer
  timer?: NodeJS.Timeout
}

const jobs = new Map<string, PrintJob>()
/** Print windows by their web contents, so the page's document requests are answered from the job. */
const printWindows = new Map<number, string>()

/** The job a print window renders, when `webContentsId` is one. */
export function printJobFor(webContentsId: number): PrintRequest | undefined {
  const token = printWindows.get(webContentsId)
  return token ? jobs.get(token)?.request : undefined
}

export interface Rendered {
  token: string
  pageCount: number
  byteLength: number
  /** The first page as a PNG data URL, for the export dialog. */
  preview: string
  layout?: { widthPx: number; heightPx: number; positions: unknown[] }
  /** What the page could not draw as written (see src/lib/print-ready.ts). */
  problems: { blockId: string | null; message: string }[]
}

const LAYOUT_TIMEOUT_MS = 30_000
/** Opening, laying out and cutting into pages: a document of hundreds of pages takes most of a minute. */
const PAGES_TIMEOUT_MS = 150_000

/** Runs in the print window: waits for the editor to load the document, then for its pages to settle. */
const WAIT_FOR_PAGES = `new Promise((resolve, reject) => {
  const started = Date.now()
  const tick = () => {
    if (typeof window.underleafPrintReady === "function") window.underleafPrintReady().then(resolve, (e) => reject(String(e)))
    else if (Date.now() - started > ${LAYOUT_TIMEOUT_MS}) reject("The document did not open for printing.")
    else setTimeout(tick, 50)
  }
  tick()
})`

interface Layout { pageCount: number; widthPx: number; heightPx: number; positions: unknown[]; problems?: Rendered["problems"] }

/** Opens the document in a hidden window, waits for its pages to be laid out and hands both to `use`. */
async function withPages<T>(token: string, request: PrintRequest, use: (window: BrowserWindow, layout: Layout) => Promise<T>): Promise<T> {
  const window = new BrowserWindow({
    show: false,
    // Wider than any paper, so the sheet is never squeezed; sized to one sheet before the picture.
    width: 1800,
    height: 1200,
    paintWhenInitiallyHidden: true,
    // No spelling in a print: it would also download dictionaries from Google.
    webPreferences: { preload: path.join(app.getAppPath(), "build", "preload.cjs"), sandbox: true, contextIsolation: true, backgroundThrottling: false, offscreen: false, spellcheck: false },
  })
  printWindows.set(window.webContents.id, token)
  const stopServing = servePrintFolder(request.documentPath)
  try {
    await window.loadURL(`${documentUrl(request.documentPath)}?print=${token}`)
    const layout = (await withTimeout(window.webContents.executeJavaScript(WAIT_FOR_PAGES, true), PAGES_TIMEOUT_MS, "The pages took too long to lay out.")) as Layout
    // The window shows exactly one sheet, so its picture is the first page.
    window.setContentSize(Math.ceil(layout.widthPx), Math.ceil(layout.heightPx))
    // The PDF's title (and the print queue's) is the page's: the document's own, not the app shell's.
    await window.webContents.executeJavaScript(`document.title = ${JSON.stringify(request.title.trim() || "Untitled")}`, true)
    await new Promise((resolve) => setTimeout(resolve, 50))
    return await use(window, layout)
  } finally {
    stopServing()
    printWindows.delete(window.webContents.id)
    window.destroy()
  }
}

/** Micrometres in a CSS pixel, for the print dialog's paper. */
const MICRONS_PER_PIXEL = 25_400 / 96

/** File > Print: the same pages as Export, in the system's print dialog; false when the person cancels. */
export async function print(request: PrintRequest): Promise<boolean> {
  const token = randomUUID()
  jobs.set(token, { request })
  try {
    return await withPages(token, request, (window, layout) => new Promise<boolean>((resolve, reject) => {
      const pageSize = { width: Math.round(layout.widthPx * MICRONS_PER_PIXEL), height: Math.round(layout.heightPx * MICRONS_PER_PIXEL) }
      window.webContents.print({ silent: false, printBackground: true, margins: { marginType: "none" }, pageSize }, (printed, reason) => {
        if (printed) resolve(true)
        else if (/cancell?ed/i.test(reason)) resolve(false)
        else reject(new Error(/printer/i.test(reason) ? "No printer was found. Add one in your system's settings, or export a PDF." : `The document could not be printed. ${reason}`.trim()))
      })
    }))
  } catch (error) {
    throw error instanceof Error ? error.message : String(error)
  } finally {
    jobs.delete(token)
  }
}

/** Lays the document out in a hidden window and prints it; the PDF waits under `token` for `save`. */
export async function render(request: PrintRequest): Promise<Rendered> {
  const token = randomUUID()
  const job: PrintJob = { request }
  jobs.set(token, job)
  try {
    return await withPages(token, request, async (window, layout) => {
      const pdf = await window.webContents.printToPDF({
        printBackground: true,
        preferCSSPageSize: true,
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
        pageSize: { width: layout.widthPx / 96, height: layout.heightPx / 96 },
        generateDocumentOutline: true,
        generateTaggedPDF: true,
      })
      if (process.env.UNDERLEAF_PRINT_DEBUG) {
        window.setContentSize(Math.ceil(layout.widthPx), Math.ceil(layout.heightPx * layout.pageCount))
        await new Promise((resolve) => setTimeout(resolve, 300))
        await writeFile(process.env.UNDERLEAF_PRINT_DEBUG, (await window.webContents.capturePage()).toPNG())
        window.setContentSize(Math.ceil(layout.widthPx), Math.ceil(layout.heightPx))
      }
      // Switch sheets only after printing. Do not scroll a document with fractional page heights.
      if (request.previewPage !== undefined) {
        const page = request.previewPage
        if (!Number.isSafeInteger(page) || page < 1 || page > layout.pageCount) throw new Error(`Choose a page from 1 to ${layout.pageCount}.`)
        await window.webContents.executeJavaScript(`new Promise(resolve => {
          document.querySelectorAll('.ul-print-page').forEach((el,i) => { if (i !== ${page - 1}) el.style.display = 'none' })
          requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))
        })`)
      }
      const image = await window.webContents.capturePage({ x: 0, y: 0, width: Math.floor(layout.widthPx), height: Math.floor(layout.heightPx) })
      job.pdf = pdf
      // A PDF nobody saves is dropped after a while.
      job.timer = setTimeout(() => jobs.delete(token), 10 * 60 * 1000)
      return { token, pageCount: layout.pageCount, byteLength: pdf.byteLength, preview: image.resize({ width: request.previewPage ? 900 : 240 }).toDataURL(),
        layout: request.previewPage ? { widthPx: layout.widthPx, heightPx: layout.heightPx, positions: layout.positions } : undefined, problems: layout.problems ?? [] }
    })
  } catch (error) {
    jobs.delete(token)
    throw error instanceof Error ? error.message : String(error)
  }
}

function fileName(title: string): string {
  const stem = title.trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").replace(/^\.+|\.+$/g, "").trim()
  return `${stem || "Untitled"}.pdf`
}

/** Saves a rendered PDF where the person chooses; false when they cancel. */
export async function save(owner: BrowserWindow | null, token: string): Promise<boolean> {
  const job = jobs.get(token)
  if (!job?.pdf) throw "The PDF is no longer ready. Export it again."
  // Tests save without a Save panel.
  if (process.env.UNDERLEAF_SAVE_DIR) {
    await writeFile(path.join(process.env.UNDERLEAF_SAVE_DIR, fileName(job.request.title)), job.pdf)
    jobs.delete(token)
    return true
  }
  const options = { defaultPath: path.join(app.getPath("documents"), fileName(job.request.title)), filters: [{ name: "PDF", extensions: ["pdf"] }] }
  const chosen = owner ? await dialog.showSaveDialog(owner, options) : await dialog.showSaveDialog(options)
  if (chosen.canceled || !chosen.filePath) return false
  await writeFile(chosen.filePath, job.pdf)
  clearTimeout(job.timer)
  jobs.delete(token)
  return true
}

/** The PDF's bytes, for tests and the command line. */
export function bytes(token: string): Buffer | undefined {
  return jobs.get(token)?.pdf
}

/** Drops a PDF that has been written elsewhere. */
export function forget(token: string): void {
  clearTimeout(jobs.get(token)?.timer)
  jobs.delete(token)
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms)
    promise.then((value) => { clearTimeout(timer); resolve(value) }, (error) => { clearTimeout(timer); reject(error) })
  })
}
