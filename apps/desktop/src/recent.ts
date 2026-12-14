/**
 * Recent documents where the platform keeps them: macOS's recent documents (File > Open Recent and the
 * Dock icon's menu), the Windows taskbar's Jump List (New Document, then the recent documents) and the
 * Windows recent files list.
 */
import path from "node:path"
import { app, type JumpListCategory } from "electron"

export interface RecentDocument {
  /** Absolute path of the file. */
  path: string
  title: string
}

/** Adds a document the person opened to the system's recent documents. */
export function noteOpened(file: string): void {
  if (!path.isAbsolute(file)) return
  try {
    app.addRecentDocument(file)
  } catch {
    // not supported here
  }
}

const quote = (value: string) => `"${value.replace(/"/g, "")}"`

/** The Jump List: a task that starts a new document and the recent documents, which open on click. */
export function jumpList(recent: RecentDocument[], exe = process.execPath): JumpListCategory[] {
  const categories: JumpListCategory[] = [
    {
      type: "tasks",
      items: [{ type: "task", title: "New Document", description: "Start a new document", program: exe, args: "--new-document", iconPath: exe, iconIndex: 0 }],
    },
  ]
  const documents = recent.filter((doc) => path.isAbsolute(doc.path)).slice(0, 10)
  if (documents.length) {
    categories.push({
      type: "custom",
      name: "Recent",
      items: documents.map((doc) => ({
        type: "task" as const,
        title: (doc.title.trim() || path.basename(doc.path, path.extname(doc.path))).slice(0, 80),
        description: doc.path,
        program: exe,
        args: quote(doc.path),
        iconPath: exe,
        iconIndex: 0,
      })),
    })
  }
  return categories
}

let lastJumpList = ""
export function updateJumpList(recent: RecentDocument[]): void {
  if (process.platform !== "win32") return
  const list = jumpList(recent)
  const key = JSON.stringify(list)
  if (key === lastJumpList) return
  lastJumpList = key
  try {
    const result = app.setJumpList(list)
    if (result !== "ok") console.error(`jump list: ${result}`)
  } catch (error) {
    console.error(`jump list: ${error instanceof Error ? error.message : String(error)}`)
  }
}
