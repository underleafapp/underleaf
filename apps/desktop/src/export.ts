/**
 * `Underleaf --underleaf-export=<request.json>`: the app as a headless PDF printer, for the command
 * line and the MCP server (`underleaf export`, crates/underleaf-mcp/src/export_pdf.rs). It prints
 * exactly as Export does in the editor (print.ts), shows no window, Dock icon or menu, keeps none of
 * the person's settings or open documents (a throwaway profile), runs beside an open app, and quits.
 *
 * The request is `{title, document, documentPath, output, result}`: the document as the engine reads
 * it, the file it came from (so its images resolve), where to write the PDF, and where to write the
 * outcome, `{pageCount, byteLength, preview}` (the first page as a PNG data URL) or `{error}` (an app on Windows has no console to print to).
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { app, session } from "electron"
import { engine } from "./engine"
import * as pdf from "./print"

const FLAG = "--underleaf-export="
const SERVER_FLAG = "--underleaf-export-server"

/** The request file when the app was started to print one document, else null. */
export const exportRequestFile: string | null = process.argv.find((arg) => arg.startsWith(FLAG))?.slice(FLAG.length) || null
/** True when started as a warm headless layout/preview/export worker reading JSON lines from stdin. */
export const exportServerMode: boolean = process.argv.includes(SERVER_FLAG)

interface ExportRequest {
  quality?: boolean
  previewPage?: number
  previewPages?: number[]
  contactSheet?: boolean
  layoutOnly?: boolean
  skipPdf?: boolean
  skipPreview?: boolean
  title?: string
  document: Record<string, unknown>
  documentPath: string
  output?: string
  result: string
}

let profile: string | null = null

/**
 * The command line that started this print gives the profile folder inside its own work folder
 * (`UNDERLEAF_EXPORT_PROFILE`), which it removes once the app has exited (Chromium writes into the
 * profile until the very end, so a folder removed from in here comes back), and its own process id
 * (`UNDERLEAF_EXPORT_PARENT`), so a print whose command line was killed stops too.
 */
const givenProfile = process.env.UNDERLEAF_EXPORT_PROFILE || null
const parentPid = Number(process.env.UNDERLEAF_EXPORT_PARENT) || null

/** Removes what this print wrote; the whole work folder when the command line is gone and cannot. */
function cleanUp(abandoned: boolean): void {
  const folder = abandoned && givenProfile ? path.dirname(givenProfile) : givenProfile ? null : profile
  if (!folder) return
  try {
    rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  } catch {
    // Chromium may still hold a file on Windows; the system's temp cleanup takes it
  }
}

function abandon(): void {
  cleanUp(true)
  engine.stop()
  app.exit(130)
}

function parentAlive(): boolean {
  if (!parentPid) return true
  try {
    process.kill(parentPid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM"
  }
}

/** Must run before the app is ready: no Dock icon, a profile of its own, and on Linux no display needed. */
export function prepareExport(): void {
  profile = givenProfile ?? mkdtempSync(path.join(os.tmpdir(), "underleaf-export-"))
  app.setPath("userData", profile)
  // Ctrl+C at the terminal reaches the app too; a killed command line is noticed within a second.
  process.on("SIGINT", abandon)
  process.on("SIGTERM", abandon)
  setInterval(() => {
    if (!parentAlive()) abandon()
  }, 1000).unref()
  if (process.platform === "darwin") app.setActivationPolicy?.("prohibited")
  // Chromium draws into memory: a server or CI machine with no X or Wayland session prints too.
  if (process.platform === "linux") app.commandLine.appendSwitch("ozone-platform", "headless")
  app.commandLine.appendSwitch("disable-gpu")
}

function configureHeadlessSession(): void {
  app.dock?.hide()
  // No spelling while printing: Chromium would otherwise fetch dictionaries from Google.
  session.defaultSession.setSpellCheckerEnabled(false)
  session.defaultSession.setSpellCheckerLanguages([])
  // PDFs print offline: a picture on the web prints as "Image unavailable" (check says so), and nothing is fetched.
  session.defaultSession.webRequest.onBeforeRequest({ urls: ["http://*/*", "https://*/*", "ws://*/*", "wss://*/*"] }, (_details, callback) => callback({ cancel: true }))
}

function formatExportError(error: unknown): string {
  let message = typeof error === "string" ? error : error instanceof Error ? error.message : String(error)
  if (message === "Printing failed") {
    const free = Math.round(os.freemem() / 1048576)
    message = `Printing failed: Chromium could not make the PDF, usually because the computer ran out of memory (${free} MB free now). Close other apps or print fewer documents at once, then try again.`
  }
  return message
}

async function handleExportRequest(requestFile: string): Promise<void> {
  const request = JSON.parse(readFileSync(requestFile, "utf8")) as ExportRequest
  const resultFile = request.result
  try {
    const skipPdf = Boolean(request.skipPdf || request.layoutOnly)
    if (!request.document || !request.documentPath || (!skipPdf && !request.output)) {
      throw new Error("The export request is missing its document or output.")
    }
    const title = String(request.title ?? request.document.title ?? "Untitled")
    const rendered = await pdf.render({
      quality: request.quality,
      previewPage: request.previewPage,
      previewPages: request.previewPages,
      contactSheet: request.contactSheet,
      layoutOnly: request.layoutOnly,
      skipPdf,
      skipPreview: request.skipPreview,
      title,
      document: request.document,
      documentPath: request.documentPath,
    })
    let byteLength = 0
    try {
      if (!skipPdf && request.output) {
        const bytes = pdf.bytes(rendered.token)
        if (!bytes) throw new Error("The PDF was not made.")
        writeFileSync(request.output, bytes)
        byteLength = bytes.byteLength
      }
    } finally {
      pdf.forget(rendered.token)
    }
    writeFileSync(resultFile, JSON.stringify({
      pageCount: rendered.pageCount,
      byteLength,
      preview: rendered.preview || undefined,
      previews: rendered.previews,
      contactSheet: rendered.contactSheet,
      contactSheetPages: rendered.contactSheet ? request.previewPages : undefined,
      layout: rendered.layout,
      problems: rendered.problems,
    }))
  } catch (error) {
    const message = formatExportError(error)
    if (resultFile) {
      try {
        writeFileSync(resultFile, JSON.stringify({ error: message }))
      } catch {
        // the command line reports the exit status instead
      }
    }
    throw message
  }
}

/** Prints the requested document, writes the PDF and the outcome, and quits. */
export async function runExport(requestFile: string): Promise<void> {
  let code = 0
  try {
    configureHeadlessSession()
    await handleExportRequest(requestFile)
  } catch (message) {
    code = 1
    process.stderr.write(`${String(message)}\n`)
  } finally {
    // Ctrl+C reaches both: the command line is gone by now and cannot remove its work folder.
    cleanUp(!parentAlive())
  }
  // The pages may have asked the engine something (the analytics choice); it goes with the app.
  engine.stop()
  app.exit(code)
}

/** Warm worker: reads `{ id, requestFile }` lines from stdin, answers `{ id, ok, error? }` on stdout, exits after idle timeout or EOF. */
export async function runExportServer(): Promise<void> {
  configureHeadlessSession()
  const IDLE_MS = 5 * 60 * 1000
  let idleTimer: NodeJS.Timeout | undefined
  const resetIdle = () => {
    clearTimeout(idleTimer)
    idleTimer = setTimeout(() => {
      cleanUp(!parentAlive())
      engine.stop()
      app.exit(0)
    }, IDLE_MS)
    idleTimer.unref()
  }
  resetIdle()
  process.stdout.write(`${JSON.stringify({ ready: true })}\n`)
  let buffer = ""
  let queue: Promise<void> = Promise.resolve()
  process.stdin.setEncoding("utf8")
  process.stdin.on("data", (chunk: string) => {
    buffer += chunk
    let nl = buffer.indexOf("\n")
    while (nl !== -1) {
      const line = buffer.slice(0, nl).trim()
      buffer = buffer.slice(nl + 1)
      if (line) {
        queue = queue.then(async () => {
          clearTimeout(idleTimer)
          let id: unknown = null
          try {
            const msg = JSON.parse(line) as { id?: unknown; requestFile?: string; quit?: boolean }
            id = msg.id ?? null
            if (msg.quit) {
              process.stdout.write(`${JSON.stringify({ id, ok: true })}\n`)
              cleanUp(!parentAlive())
              engine.stop()
              app.exit(0)
              return
            }
            if (!msg.requestFile) throw new Error("Missing requestFile.")
            await handleExportRequest(msg.requestFile)
            process.stdout.write(`${JSON.stringify({ id, ok: true })}\n`)
          } catch (error) {
            process.stdout.write(`${JSON.stringify({ id, ok: false, error: formatExportError(error) })}\n`)
          }
          resetIdle()
        })
      }
      nl = buffer.indexOf("\n")
    }
  })
  process.stdin.on("end", () => {
    void queue.finally(() => {
      cleanUp(!parentAlive())
      engine.stop()
      app.exit(0)
    })
  })
  process.stdin.resume()
}
