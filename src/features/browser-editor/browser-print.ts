import type { UnderleafDocument } from "@/editor/document/schema"
import { saveBrowserDocument } from "./browser-document-storage"

/**
 * PDFs on the website: the browser prints the same pages the app does. The
 * draft is written, a hidden frame opens it in print mode (`/write?print=1`,
 * src/lib/print-mode.ts), and once its pages are laid out the frame opens
 * the browser's print window, where the person picks Save as PDF.
 */

const DONE = "underleaf-print-done"

/** Called inside the print frame: wait for the pages, size the paper, print. */
export function printWhenReady(ready: () => Promise<{ widthPx: number; heightPx: number }>): void {
  void ready().then(({ widthPx, heightPx }) => {
    const style = document.createElement("style")
    style.textContent = `@page { size: ${widthPx / 96}in ${heightPx / 96}in; margin: 0 }`
    document.head.appendChild(style)
    window.addEventListener("afterprint", () => window.parent.postMessage(DONE, window.location.origin), { once: true })
    window.print()
  })
}

/** Called from the editor's Download dialog; resolves when the print window closes. */
export async function printInBrowser(document: UnderleafDocument, widthPx: number): Promise<void> {
  await saveBrowserDocument(document)
  const frame = window.document.createElement("iframe")
  frame.setAttribute("aria-hidden", "true")
  frame.tabIndex = -1
  // Laid out at the paper's width but off screen: a frame that is not displayed has no layout to print.
  frame.style.cssText = `position:fixed;left:-100000px;top:0;width:${Math.ceil(widthPx)}px;height:1200px;border:0;opacity:0;pointer-events:none`
  frame.src = "/write?print=1"
  await new Promise<void>((resolve) => {
    const finish = (event: MessageEvent) => {
      if (event.source !== frame.contentWindow || event.data !== DONE) return
      window.removeEventListener("message", finish)
      resolve()
    }
    window.addEventListener("message", finish)
    window.document.body.appendChild(frame)
  })
  frame.remove()
}
