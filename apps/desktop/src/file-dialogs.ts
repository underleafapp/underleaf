import { writeFileSync } from "node:fs"
import { readFile } from "node:fs/promises"
import path from "node:path"
import { app, type BrowserWindow, dialog } from "electron"
import { engine } from "./engine"

export async function pickDocumentFile(owner: BrowserWindow | null, title: string): Promise<string | undefined> {
  const options = {
    title,
    properties: ["openFile" as const],
    filters: [{ name: "Underleaf, Markdown and Word documents", extensions: ["uleaf", "underleaf", "md", "markdown", "docx"] }],
  }
  const chosen = owner ? await dialog.showOpenDialog(owner, options) : await dialog.showOpenDialog(options)
  return chosen.canceled ? undefined : chosen.filePaths[0]
}

/** Chipi's attach button: files chosen in the system's Open panel, saved beside the document like pasted ones. */
export async function pickAttachments(window: BrowserWindow | null, documentPath: string): Promise<unknown[]> {
  const options = {
    title: "Attach files",
    buttonLabel: "Attach",
    properties: ["openFile" as const, "multiSelections" as const],
    filters: [
      { name: "Images, PDFs, documents and text", extensions: ["png", "jpg", "jpeg", "gif", "webp", "bmp", "tif", "tiff", "svg", "heic", "avif", "pdf", "docx", "txt", "md", "markdown", "csv", "tsv", "json", "yaml", "yml", "toml", "xml", "html", "htm", "tex", "bib", "rtf", "py", "js", "ts", "rs", "r", "log"] },
    ],
  }
  const chosen = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options)
  if (chosen.canceled) return []
  const attached: unknown[] = []
  for (const file of chosen.filePaths.slice(0, 50)) {
    const bytes = await readFile(file)
    attached.push(await engine.call("agents_attach", { path: documentPath, name: path.basename(file), contentType: "", bytes: bytes.toString("base64") }))
  }
  return attached
}

export function closeUnsaved(window: BrowserWindow): boolean {
  return dialog.showMessageBoxSync(window, {
    type: "warning",
    message: "Your latest changes aren’t saved",
    detail: "Underleaf couldn’t write them to the file. Closing now loses them.",
    buttons: ["Cancel", "Close Without Saving"],
    defaultId: 0,
    cancelId: 0,
  }) === 1
}

/** A download from the page, saved where the person chooses; false when they cancel. */
export async function saveFile(owner: BrowserWindow | null, name: string, bytes: Buffer): Promise<boolean> {
  const stem = path.basename(name)
  // Tests save without a Save panel.
  if (process.env.UNDERLEAF_SAVE_DIR) {
    writeFileSync(path.join(process.env.UNDERLEAF_SAVE_DIR, stem), bytes)
    return true
  }
  const extension = path.extname(stem).slice(1)
  const options = { defaultPath: path.join(app.getPath("documents"), stem), ...(extension ? { filters: [{ name: extension.toUpperCase(), extensions: [extension] }] } : {}) }
  const chosen = owner ? await dialog.showSaveDialog(owner, options) : await dialog.showSaveDialog(options)
  if (chosen.canceled || !chosen.filePath) return false
  writeFileSync(chosen.filePath, bytes)
  return true
}
