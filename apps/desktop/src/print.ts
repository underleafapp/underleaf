/**
 * PDFs come from Chromium printing the editor's own pages. The document is opened read-only in a
 * hidden window in print mode (`?print=<token>`: no desk gap, no zoom, no controls; see
 * src/lib/print-mode.ts), and once its pages are laid out the window prints at the paper's size
 * with no margins, so each sheet of the page view becomes one page of the PDF.
 */
import { randomUUID } from "node:crypto"
import { writeFile } from "node:fs/promises"
import path from "node:path"
import { app, BrowserWindow, dialog, type NativeImage } from "electron"
import { documentUrl, servePrintFolder } from "./protocol"

export interface PrintRequest {
  quality?: boolean
  previewPage?: number
  previewPages?: number[]
  contactSheet?: boolean
  layoutOnly?: boolean
  skipPdf?: boolean
  skipPreview?: boolean
  /** Keep the laid-out pages open for `page`, until `forget` or `save`: the Export dialog shows them one at a time. */
  keepPages?: boolean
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
  /** The laid-out pages, while they are kept. */
  pages?: { window: BrowserWindow; layout: Layout; close: () => void }
  /** Pictures are taken one after the other: a page is alone in the window while its picture is taken. */
  picture?: Promise<unknown>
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
  /** The first page (or requested previewPage) as a PNG data URL, for the export dialog. */
  preview: string
  previews?: { page: number; dataUrl: string }[]
  contactSheet?: string
  layout?: { widthPx: number; heightPx: number; positions: unknown[]; quality?: Layout["quality"] }
  /** What the page could not draw as written (see src/lib/print-ready.ts). */
  problems: { blockId: string | null; message: string }[]
}

const LAYOUT_TIMEOUT_MS = 30_000
/** Opening, laying out and cutting into pages: a document of hundreds of pages takes most of a minute. */
const PAGES_TIMEOUT_MS = 150_000

/** Runs in the print window: waits for the editor to load the document, then for its pages to settle. */
const waitForPages = (quality: boolean) => `new Promise((resolve, reject) => {
  const started = Date.now()
  const tick = () => {
    if (typeof window.underleafPrintReady === "function") window.underleafPrintReady(${quality}).then(resolve, (e) => reject(String(e)))
    else if (Date.now() - started > ${LAYOUT_TIMEOUT_MS}) reject("The document did not open for printing.")
    else setTimeout(tick, 50)
  }
  tick()
})`

interface Layout { pageCount: number; widthPx: number; heightPx: number; positions: unknown[]; problems?: Rendered["problems"]; quality?: { reviewPages: number[] } }

/** Opens the document in a hidden window, waits for its pages to be laid out and hands both to `use`. */
async function withPages<T>(token: string, request: PrintRequest, use: (window: BrowserWindow, layout: Layout) => Promise<T>, keep?: (window: BrowserWindow, layout: Layout, close: () => void) => void): Promise<T> {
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
  const id = window.webContents.id
  let kept = false
  const close = () => {
    stopServing()
    printWindows.delete(id)
    if (!window.isDestroyed()) window.destroy()
  }
  try {
    await window.loadURL(`${documentUrl(request.documentPath)}?print=${token}`)
    const layout = (await withTimeout(window.webContents.executeJavaScript(waitForPages(request.quality === true), true), PAGES_TIMEOUT_MS, "The pages took too long to lay out.")) as Layout
    // The window shows exactly one sheet, so its picture is the first page.
    window.setContentSize(Math.ceil(layout.widthPx), Math.ceil(layout.heightPx))
    // The PDF's title (and the print queue's) is the page's: the document's own, not the app shell's.
    await window.webContents.executeJavaScript(`document.title = ${JSON.stringify(request.title.trim() || "Untitled")}`, true)
    await new Promise((resolve) => setTimeout(resolve, 50))
    const result = await use(window, layout)
    if (keep) {
      kept = true
      keep(window, layout, close)
    }
    return result
  } finally {
    if (!kept) close()
  }
}

/** How wide the pictures of pages are, in pixels: sharp in the Export dialog on a dense screen. */
const PICTURE_WIDTH = 1000

/** Shows one page alone in the print window and takes its picture. */
async function capturePage(window: BrowserWindow, layout: Layout, page: number, width: number): Promise<NativeImage> {
  if (!Number.isSafeInteger(page) || page < 1 || page > layout.pageCount) throw new Error(`Choose a page from 1 to ${layout.pageCount}.`)
  // The other sheets are hidden rather than scrolled past: a page's height can be a fraction of a pixel.
  await window.webContents.executeJavaScript(`new Promise(resolve => {
    document.querySelectorAll('.ul-print-page').forEach((el,i) => { el.style.display = i === ${page - 1} ? '' : 'none' })
    requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))
  })`)
  const image = await window.webContents.capturePage({ x: 0, y: 0, width: Math.floor(layout.widthPx), height: Math.floor(layout.heightPx) })
  return image.resize({ width })
}

const picturePage = async (window: BrowserWindow, layout: Layout, page: number, width: number) => (await capturePage(window, layout, page, width)).toDataURL()

/** The first page alone as a JPEG, for the home screen's cards (pictures.ts). */
export async function firstPage(request: PrintRequest, width: number): Promise<Buffer> {
  const token = randomUUID()
  jobs.set(token, { request })
  try {
    return await withPages(token, request, async (window, layout) => (await capturePage(window, layout, 1, width)).toJPEG(88))
  } finally {
    jobs.delete(token)
  }
}

/** One page of a rendered PDF as a PNG data URL (`render` with `keepPages`). */
export async function page(token: string, number: number): Promise<string> {
  const job = jobs.get(token)
  const pages = job?.pages
  if (!job || !pages) throw "The pages are no longer open. Open Export again."
  const picture = (job.picture ?? Promise.resolve()).catch(() => undefined).then(() => picturePage(pages.window, pages.layout, number, PICTURE_WIDTH))
  job.picture = picture
  return picture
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

async function buildContactSheet(window: BrowserWindow, layout: Layout, pages?: number[]): Promise<string> {
  const selected = pages ?? Array.from({ length: Math.min(layout.pageCount, 24) }, (_, i) => i + 1)
  const maxPages = selected.length
  const cols = Math.min(4, maxPages)
  const rows = Math.ceil(maxPages / cols)
  const thumbWidth = 360
  const thumbHeight = Math.round((layout.heightPx / layout.widthPx) * thumbWidth)
  const items: { page: number; dataUrl: string }[] = []
  for (const p of selected) {
    items.push({ page: p, dataUrl: await picturePage(window, layout, p, thumbWidth) })
  }
  const script = `(async () => {
    const items = ${JSON.stringify(items)};
    const cols = ${cols}, rows = ${rows}, tw = ${thumbWidth}, th = ${thumbHeight}, pad = 16, labelH = 22;
    const canvas = document.createElement('canvas');
    canvas.width = cols * tw + (cols + 1) * pad;
    canvas.height = rows * (th + labelH) + (rows + 1) * pad;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#f3f4f6';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.font = '600 13px sans-serif';
    for (let i = 0; i < items.length; i++) {
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = items[i].dataUrl; });
      const c = i % cols, r = Math.floor(i / cols);
      const x = pad + c * (tw + pad), y = pad + r * (th + labelH + pad);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x - 1, y - 1, tw + 2, th + 2);
      ctx.strokeStyle = '#d1d5db';
      ctx.strokeRect(x - 1, y - 1, tw + 2, th + 2);
      ctx.drawImage(img, x, y, tw, th);
      ctx.fillStyle = '#374151';
      ctx.fillText('Page ' + items[i].page + ' of ${layout.pageCount}', x + 4, y + th + 16);
    }
    return canvas.toDataURL('image/png');
  })()`
  return (await window.webContents.executeJavaScript(script, true)) as string
}

/** Lays the document out in a hidden window and prints it; the PDF waits under `token` for `save`. */
export async function render(request: PrintRequest): Promise<Rendered> {
  const token = randomUUID()
  const job: PrintJob = { request }
  jobs.set(token, job)
  try {
    return await withPages(token, request, async (window, layout) => {
      const skipPdf = Boolean(request.skipPdf || request.layoutOnly)
      const pdf = skipPdf ? undefined : await window.webContents.printToPDF({
        printBackground: true,
        preferCSSPageSize: true,
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
        pageSize: { width: layout.widthPx / 96, height: layout.heightPx / 96 },
        generateDocumentOutline: true,
        generateTaggedPDF: true,
      })
      if (!skipPdf && process.env.UNDERLEAF_PRINT_DEBUG) {
        window.setContentSize(Math.ceil(layout.widthPx), Math.ceil(layout.heightPx * layout.pageCount))
        await new Promise((resolve) => setTimeout(resolve, 300))
        await writeFile(process.env.UNDERLEAF_PRINT_DEBUG, (await window.webContents.capturePage()).toPNG())
        window.setContentSize(Math.ceil(layout.widthPx), Math.ceil(layout.heightPx))
      }
      let preview = ""
      let previews: { page: number; dataUrl: string }[] | undefined
      let contactSheet: string | undefined
      if (request.layoutOnly && request.contactSheet && layout.quality?.reviewPages.length) {
        contactSheet = await buildContactSheet(window, layout, layout.quality.reviewPages)
      } else if (!request.layoutOnly) {
        const selected = request.previewPages?.length ? Array.from(new Set(request.previewPages)) : undefined
        if (selected && (selected.length > 24 || selected.some(p => !Number.isSafeInteger(p) || p < 1 || p > layout.pageCount))) {
          throw new Error(`Choose up to 24 pages from 1 to ${layout.pageCount}.`)
        }
        if (request.contactSheet) {
          contactSheet = await buildContactSheet(window, layout, selected)
        } else if (selected) {
          previews = []
          for (const p of selected) {
            previews.push({ page: p, dataUrl: await picturePage(window, layout, p, 900) })
          }
        } else if (!request.skipPreview) {
          // Sheets are switched only after printing.
          preview = await picturePage(window, layout, request.previewPage ?? 1, request.keepPages ? PICTURE_WIDTH : request.previewPage ? 900 : 240)
        }
      }
      if (pdf) {
        job.pdf = pdf
        // A PDF nobody saves is dropped after a while.
        job.timer = setTimeout(() => forget(token), 10 * 60 * 1000)
      }
      const wantLayout = Boolean(request.layoutOnly || request.previewPage || request.previewPages?.length || request.contactSheet)
      return {
        token,
        pageCount: layout.pageCount,
        byteLength: pdf?.byteLength ?? 0,
        preview,
        previews,
        contactSheet,
        layout: wantLayout ? { widthPx: layout.widthPx, heightPx: layout.heightPx, positions: layout.positions, quality: layout.quality } : undefined,
        problems: layout.problems ?? [],
      }
    }, request.keepPages ? (window, layout, close) => { job.pages = { window, layout, close } } : undefined)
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
    forget(token)
    return true
  }
  const options = { defaultPath: path.join(app.getPath("documents"), fileName(job.request.title)), filters: [{ name: "PDF", extensions: ["pdf"] }] }
  const chosen = owner ? await dialog.showSaveDialog(owner, options) : await dialog.showSaveDialog(options)
  if (chosen.canceled || !chosen.filePath) return false
  await writeFile(chosen.filePath, job.pdf)
  forget(token)
  return true
}

/** The PDF's bytes, for tests and the command line. */
export function bytes(token: string): Buffer | undefined {
  return jobs.get(token)?.pdf
}

/** Drops a PDF, and its pages, once nobody needs them. */
export function forget(token: string): void {
  const job = jobs.get(token)
  clearTimeout(job?.timer)
  job?.pages?.close()
  jobs.delete(token)
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms)
    promise.then((value) => { clearTimeout(timer); resolve(value) }, (error) => { clearTimeout(timer); reject(error) })
  })
}
