/** The menu bar, and the system popup menus and alerts the page asks for (`src/lib/native-ui.ts`). */
import { BrowserWindow, dialog, Menu, type MenuItemConstructorOptions } from "electron"

const SITE = "https://underleaf.xyz"
const mac = process.platform === "darwin"

export interface MenuActions {
  newDocument(): void
  importDocument(): void
  showLauncher(): void
  showSettings(): void
  openRecent(path: string): void
  openLink(url: string): void
  checkForUpdates(): void
  restartToUpdate(): void
  /** Runs a script in the focused window. */
  run(script: string): void
}

export interface MenuState {
  updateReady: string | null
  checking: boolean
  recent: Array<{ path: string; title: string }>
}

const editorCommand = (command: string) => `window.underleafEditor && window.underleafEditor.run(${JSON.stringify(command)})`

export function buildMenu(state: MenuState, a: MenuActions): Menu {
  const item = (label: string, click: () => void, accelerator?: string): MenuItemConstructorOptions => ({ label, click, accelerator })
  // Shortcuts the page handles itself: on Windows and Linux the key goes to the page (the menu only
  // shows it), so the editor sees it with its selection and focus as they are.
  const page = (options: MenuItemConstructorOptions): MenuItemConstructorOptions => (mac ? options : { ...options, registerAccelerator: false })
  const editor = (label: string, command: string, accelerator?: string) => item(label, () => a.run(editorCommand(command)), accelerator)
  const mark = (label: string, name: string, accelerator?: string) => page(item(label, () => a.run(`window.underleafEditor && window.underleafEditor.mark(${JSON.stringify(name)})`), accelerator))
  const link = (label: string, target: string) => item(label, () => a.openLink(target.startsWith("/") ? `${SITE}${target}` : target))

  const recent: MenuItemConstructorOptions[] = state.recent.length
    ? state.recent.map((doc) => item(doc.title.trim() || "Untitled", () => a.openRecent(doc.path)))
    : [{ label: "No Recent Documents", enabled: false }]
  const update: MenuItemConstructorOptions = state.updateReady
    ? item(`Restart to Update to ${state.updateReady}`, a.restartToUpdate)
    : { label: state.checking ? "Checking for Updates…" : "Check for Updates…", enabled: !state.checking, click: a.checkForUpdates }

  const file: MenuItemConstructorOptions[] = [
    item("New Document", a.newDocument, "CmdOrCtrl+N"),
    item("Open…", a.showLauncher, "CmdOrCtrl+O"),
    { label: "Open Recent", submenu: [...recent, { type: "separator" }, item("All Documents", a.showLauncher, "CmdOrCtrl+Shift+D")] },
    item("Import…", a.importDocument),
    { type: "separator" },
    mac ? { role: "close" } : item("Close Window", () => BrowserWindow.getFocusedWindow()?.close(), "CmdOrCtrl+W"),
    editor("Save", "editor.save", "CmdOrCtrl+S"),
    editor("Export as PDF…", "editor.export-pdf", "CmdOrCtrl+Shift+E"),
    editor("Print…", "editor.export-pdf", "CmdOrCtrl+P"),
    editor("Version History…", "editor.version-history", "CmdOrCtrl+Alt+Y"),
    ...(mac ? [] : [{ type: "separator" } as const, item("Settings…", a.showSettings, "CmdOrCtrl+,"), update, { type: "separator" } as const, { role: "quit" } as const]),
  ]

  const template: MenuItemConstructorOptions[] = [
    ...(mac
      ? [{
          label: "Underleaf",
          submenu: [
            { role: "about" },
            update,
            { type: "separator" },
            item("Settings…", a.showSettings, "CmdOrCtrl+,"),
            { type: "separator" },
            { role: "services" },
            { type: "separator" },
            { role: "hide" },
            { role: "hideOthers" },
            { role: "unhide" },
            { type: "separator" },
            { role: "quit" },
          ],
        } satisfies MenuItemConstructorOptions]
      : []),
    { label: "File", submenu: file },
    {
      label: "Edit",
      submenu: [
        page({ role: "undo" }),
        page({ role: "redo" }),
        { type: "separator" },
        page({ role: "cut" }),
        page({ role: "copy" }),
        page({ role: "paste" }),
        page({ role: "selectAll" }),
        { type: "separator" },
        page(editor("Find…", "editor.find", "CmdOrCtrl+F")),
        page(editor("Find Next", "editor.find-next", "CmdOrCtrl+G")),
        page(editor("Find Previous", "editor.find-previous", "CmdOrCtrl+Shift+G")),
        page(editor("Find and Replace…", "editor.find-replace", "CmdOrCtrl+Alt+F")),
        { type: "separator" },
        page(item("Command Menu…", () => a.run("window.dispatchEvent(new Event('underleaf:command-menu-open'))"), "CmdOrCtrl+K")),
      ],
    },
    {
      label: "Format",
      submenu: [
        mark("Bold", "bold", "CmdOrCtrl+B"),
        mark("Italic", "italic", "CmdOrCtrl+I"),
        mark("Underline", "underline", "CmdOrCtrl+U"),
        mark("Strikethrough", "strikethrough", "CmdOrCtrl+Shift+X"),
        mark("Code", "code", "CmdOrCtrl+E"),
        { type: "separator" },
        mark("Subscript", "subscript"),
        mark("Superscript", "superscript"),
        mark("Highlight", "highlight", "CmdOrCtrl+Shift+H"),
      ],
    },
    {
      label: "View",
      submenu: [
        editor("Show or Hide Side Panel", "editor.toggle-page-settings", "CmdOrCtrl+Alt+P"),
        item("Zoom In", () => a.run("window.underleafZoom && window.underleafZoom.step(1)"), "CmdOrCtrl+="),
        item("Zoom Out", () => a.run("window.underleafZoom && window.underleafZoom.step(-1)"), "CmdOrCtrl+-"),
        item("Fit to Window", () => a.run("window.underleafZoom && window.underleafZoom.fit()"), "CmdOrCtrl+0"),
        { type: "separator" },
        item("Reload", () => BrowserWindow.getFocusedWindow()?.webContents.reload(), "CmdOrCtrl+R"),
        { role: "togglefullscreen" },
        ...(process.env.UNDERLEAF_DEVTOOLS === "1" ? [{ role: "toggleDevTools" } as const] : []),
      ],
    },
    { label: "Window", submenu: [{ role: "minimize" }, { role: "zoom" }, ...(mac ? [{ type: "separator" } as const, { role: "front" } as const] : [])] },
    {
      role: "help",
      submenu: [
        item("Take the Tour", () => a.run("window.dispatchEvent(new Event('underleaf:take-tour'))")),
        { type: "separator" },
        link("Underleaf Help", "/help"),
        link("Release Notes", "/blog"),
        link("Privacy Policy", "/privacy"),
        link("Terms of Service", "/terms"),
        { type: "separator" },
        link("Contact Support", "mailto:support@underleaf.xyz"),
        link("Report an Issue", "https://github.com/underleafapp/underleaf/issues"),
      ],
    },
  ]
  return Menu.buildFromTemplate(template)
}

/** One row of a popup menu, as the page describes it. */
export interface PopupItem {
  id?: string
  label?: string
  separator?: boolean
  disabled?: boolean
  checked?: boolean
  accelerator?: string
  items?: PopupItem[]
}

function popupTemplate(items: PopupItem[], choose: (id: string) => void): MenuItemConstructorOptions[] {
  const built: MenuItemConstructorOptions[] = []
  for (const row of items) {
    if (row.separator) {
      // A separator first, last or after another separator draws as an empty gap.
      if (built.length > 0 && built[built.length - 1]!.type !== "separator") built.push({ type: "separator" })
      continue
    }
    const label = row.label ?? ""
    if (row.items && row.items.length > 0) {
      built.push({ label, enabled: !row.disabled, submenu: popupTemplate(row.items, choose) })
      continue
    }
    const id = row.id ?? label
    built.push({
      label,
      enabled: !row.disabled,
      ...(row.checked === undefined ? {} : { type: "checkbox" as const, checked: row.checked }),
      ...(row.accelerator ? { accelerator: row.accelerator, registerAccelerator: false } : {}),
      click: () => choose(id),
    })
  }
  if (built[built.length - 1]?.type === "separator") built.pop()
  return built
}

/** Shows a system menu at `x`, `y` (CSS pixels in the window) or at the pointer; the chosen row's id, or null. */
export function popupMenu(window: BrowserWindow, items: PopupItem[], x?: number, y?: number): Promise<string | null> {
  return new Promise((resolve) => {
    let chosen: string | null = null
    const menu = Menu.buildFromTemplate(popupTemplate(items, (id) => { chosen = id }))
    const at = typeof x === "number" && typeof y === "number" ? { x: Math.round(x), y: Math.round(y) } : {}
    // The click handler runs before the close callback, so the answer is known by then.
    menu.popup({ window, ...at, callback: () => setTimeout(() => resolve(chosen), 0) })
  })
}

/** A yes or no question in a system alert; true for the confirming button. */
export async function confirmDialog(window: BrowserWindow, request: { title: string; message: string; confirm?: string; destructive?: boolean }): Promise<boolean> {
  const { response } = await dialog.showMessageBox(window, {
    type: request.destructive ? "warning" : "question",
    message: request.title,
    detail: request.message,
    buttons: [request.confirm || "OK", "Cancel"],
    defaultId: request.destructive ? 1 : 0,
    cancelId: 1,
  })
  return response === 0
}
