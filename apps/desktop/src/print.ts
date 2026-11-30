import { writeFile } from "node:fs/promises"
import path from "node:path"
import { app, BrowserWindow, dialog, shell } from "electron"
import { paginateLoop, runPaginationPass, type PaginationPassInput, type PaginationPassResult } from "@underleaf/document-export/print/paginate-pass"

/**
 * Saves the editor's print HTML (buildPrintView) as a PDF, the way the CLI
 * renders one, on every platform: a Save panel, then the file, with no print
 * panel in between (the system print panel was a detour for a PDF, and
 * Electron will not open it at all on a computer with no printer).
 *
 * The HTML is written into a hidden window on the engine's origin, so the
 * fonts and media it links to resolve as they do in the editor. With
 * `pagedBundle` (Paged.js, sent by the page) it is first laid out in pages
 * as the CLI does, which fills in page numbers (table of contents, "see
 * page 4") and puts footnotes at the foot of their page.
 */
export async function exportPdf(engineUrl: string, html: string, title: string | undefined, pagedBundle?: string, parent?: BrowserWindow): Promise<void> {
  const file = await askForPdfPath(title, parent)
  if (!file) return
  const view = new BrowserWindow({ show: false, width: 1000, height: 1100, webPreferences: { sandbox: true, contextIsolation: true } })
  try {
    await view.loadURL(new URL("robots.txt", engineUrl).href)
    const load = async () => {
      await view.webContents.executeJavaScript(`document.open(); document.write(${JSON.stringify(html)}); document.close(); document.title = ${JSON.stringify(title ?? "Underleaf")};`)
      await view.webContents.executeJavaScript("document.fonts.ready.then(() => undefined)")
    }
    await load()
    if (pagedBundle) {
      // Scripts run here as from the devtools console, past the page's own script policy.
      const inject = () => view.webContents.executeJavaScript(`${pagedBundle}\n;undefined`)
      await inject()
      await paginateLoop(
        async () => {
          await load()
          await inject()
        },
        (input: PaginationPassInput) => view.webContents.executeJavaScript(`(${runPaginationPass.toString()})(${JSON.stringify(input)})`) as Promise<PaginationPassResult>,
      )
    } else {
      // Let fonts and layout settle before rendering.
      await view.webContents.executeJavaScript("new Promise((done) => setTimeout(done, 800))")
    }
    const pdf = await view.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true, margins: { top: 0, bottom: 0, left: 0, right: 0 }, generateTaggedPDF: true, generateDocumentOutline: true })
    await writeFile(file, pdf)
    shell.showItemInFolder(file)
  } finally {
    if (!view.isDestroyed()) view.destroy()
  }
}

/** The Save panel, named after the document and opening in Downloads; undefined when cancelled. */
async function askForPdfPath(title: string | undefined, parent?: BrowserWindow): Promise<string | undefined> {
  const name = `${(title ?? "").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").trim() || "Untitled"}.pdf`
  const options = { defaultPath: path.join(app.getPath("downloads"), name), filters: [{ name: "PDF", extensions: ["pdf"] }] }
  const choice = parent && !parent.isDestroyed() ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options)
  return choice.canceled || !choice.filePath ? undefined : choice.filePath
}
