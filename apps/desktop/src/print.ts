import { BrowserWindow } from "electron"
import { paginateLoop, runPaginationPass, type PaginationPassInput, type PaginationPassResult } from "@underleaf/document-export/print/paginate-pass"

/**
 * Prints the editor's print HTML (buildPrintView) with the system print panel.
 * The HTML is written into a hidden window on the engine's origin, so the
 * fonts and media it links to resolve as they do in the editor. With
 * `pagedBundle` (Paged.js, sent by the page) it is first laid out in pages
 * as the CLI does before printing, which fills in page numbers (table of
 * contents, "see page 4") and puts footnotes at the foot of their page.
 */
export async function printHtml(engineUrl: string, html: string, title: string | undefined, pagedBundle?: string): Promise<void> {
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
      // Let fonts and layout settle before printing.
      await view.webContents.executeJavaScript("new Promise((done) => setTimeout(done, 800))")
    }
    await new Promise<void>((resolve, reject) => {
      view.webContents.print({ silent: false, printBackground: true, margins: { marginType: "none" } }, (success, reason) => {
        if (success || reason === "cancelled" || reason === "Print job canceled") resolve()
        else reject(new Error(reason || "Printing failed."))
      })
    })
  } finally {
    if (!view.isDestroyed()) view.destroy()
  }
}
