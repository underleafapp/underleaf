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

/** The request file when the app was started to print one document, else null. */
export const exportRequestFile: string | null = process.argv.find((arg) => arg.startsWith(FLAG))?.slice(FLAG.length) || null

interface ExportRequest {
  previewPage?: number
  title?: string
  document: Record<string, unknown>
  documentPath: string
  output: string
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

/** Prints the requested document, writes the PDF and the outcome, and quits. */
export async function runExport(requestFile: string): Promise<void> {
  let resultFile: string | null = null
  let code = 0
  try {
    app.dock?.hide()
    // No spelling while printing: Chromium would otherwise fetch dictionaries from Google.
    session.defaultSession.setSpellCheckerEnabled(false)
    session.defaultSession.setSpellCheckerLanguages([])
    // PDFs print offline: a picture on the web prints as "Image unavailable" (check says so), and nothing is fetched.
    session.defaultSession.webRequest.onBeforeRequest({ urls: ["http://*/*", "https://*/*", "ws://*/*", "wss://*/*"] }, (_details, callback) => callback({ cancel: true }))
    const request = JSON.parse(readFileSync(requestFile, "utf8")) as ExportRequest
    resultFile = request.result
    if (!request.document || !request.documentPath || !request.output) throw new Error("The export request is missing its document or output.")
    const title = String(request.title ?? request.document.title ?? "Untitled")
    const rendered = await pdf.render({ previewPage: request.previewPage, title, document: request.document, documentPath: request.documentPath })
    const bytes = pdf.bytes(rendered.token)
    if (!bytes) throw new Error("The PDF was not made.")
    writeFileSync(request.output, bytes)
    pdf.forget(rendered.token)
    writeFileSync(resultFile, JSON.stringify({ pageCount: rendered.pageCount, byteLength: bytes.byteLength, preview: rendered.preview, layout: rendered.layout, problems: rendered.problems }))
  } catch (error) {
    code = 1
    let message = typeof error === "string" ? error : error instanceof Error ? error.message : String(error)
    // Chromium's own words when the page could not be laid out, most often for want of memory.
    if (message === "Printing failed") {
      const free = Math.round(os.freemem() / 1048576)
      message = `Printing failed: Chromium could not make the PDF, usually because the computer ran out of memory (${free} MB free now). Close other apps or print fewer documents at once, then try again.`
    }
    if (resultFile) {
      try {
        writeFileSync(resultFile, JSON.stringify({ error: message }))
      } catch {
        // the command line reports the exit status instead
      }
    }
    process.stderr.write(`${message}\n`)
  } finally {
    // Ctrl+C reaches both: the command line is gone by now and cannot remove its work folder.
    cleanUp(!parentAlive())
  }
  // The pages may have asked the engine something (the analytics choice); it goes with the app.
  engine.stop()
  app.exit(code)
}
