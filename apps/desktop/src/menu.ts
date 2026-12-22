/** The menu bar, and the system popup menus and alerts the page asks for (`src/lib/native-ui.ts`). */
import { BrowserWindow, clipboard, dialog, Menu, type MenuItemConstructorOptions } from "electron"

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
  /** The update item's label while an update downloads. */
  updateLabel?: string
  checking: boolean
  recent: Array<{ path: string; title: string }>
  /** The file of the document window in front, for File > Share. */
  currentFile: string | null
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

  // macOS keeps its own list of recent documents (opened anywhere: Finder, Spotlight, the Dock); it
  // fills the menu itself and opens a chosen one with the app's open-file event.
  const recent: MenuItemConstructorOptions[] = mac
    ? [{ role: "recentDocuments", submenu: [{ role: "clearRecentDocuments" }] } as MenuItemConstructorOptions]
    : state.recent.length
      ? state.recent.map((doc) => item(doc.title.trim() || "Untitled", () => a.openRecent(doc.path)))
      : [{ label: "No Recent Documents", enabled: false }]
  // macOS's Share menu (Mail, Messages, AirDrop, Notes…) with the document file in front.
  const share: MenuItemConstructorOptions[] = mac
    ? [state.currentFile
        ? { role: "shareMenu", label: "Share", sharingItem: { filePaths: [state.currentFile] } }
        : { label: "Share", enabled: false }]
    : []
  const update: MenuItemConstructorOptions = state.updateReady
    ? item(`Restart to Update to ${state.updateReady}`, a.restartToUpdate)
    : { label: state.updateLabel ?? (state.checking ? "Checking for Updates…" : "Check for Updates…"), enabled: !state.checking, click: a.checkForUpdates }

  const file: MenuItemConstructorOptions[] = [
    item("New Document", a.newDocument, "CmdOrCtrl+N"),
    item("Open…", a.showLauncher, "CmdOrCtrl+O"),
    mac
      ? { label: "Open Recent", submenu: recent }
      : { label: "Open Recent", submenu: [...recent, { type: "separator" }, item("All Documents", a.showLauncher, "CmdOrCtrl+Shift+D")] },
    ...(mac ? [item("All Documents", a.showLauncher, "CmdOrCtrl+Shift+D")] : []),
    item("Import…", a.importDocument),
    { type: "separator" },
    mac ? { role: "close" } : item("Close Window", () => BrowserWindow.getFocusedWindow()?.close(), "CmdOrCtrl+W"),
    editor("Save", "editor.save", "CmdOrCtrl+S"),
    editor("Export…", "editor.export-pdf", "CmdOrCtrl+Shift+E"),
    editor("Print…", "editor.print", "CmdOrCtrl+P"),
    editor("Version History…", "editor.version-history", "CmdOrCtrl+Alt+Y"),
    ...(share.length ? [{ type: "separator" } as const, ...share] : []),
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
        editor("Show or Hide Sidebar", "editor.toggle-page-settings", "CmdOrCtrl+Alt+P"),
        item("Zoom In", () => a.run("window.underleafZoom && window.underleafZoom.step(1)"), "CmdOrCtrl+="),
        item("Zoom Out", () => a.run("window.underleafZoom && window.underleafZoom.step(-1)"), "CmdOrCtrl+-"),
        item("Fit to Window", () => a.run("window.underleafZoom && window.underleafZoom.fit()"), "CmdOrCtrl+0"),
        item("Pages or Continuous View", () => a.run("window.underleafViewMode && window.underleafViewMode.toggle()")),
        { type: "separator" },
        item("Reload", () => BrowserWindow.getFocusedWindow()?.webContents.reload(), "CmdOrCtrl+R"),
        { role: "togglefullscreen" },
        ...(process.env.UNDERLEAF_DEVTOOLS === "1" ? [{ role: "toggleDevTools" } as const] : []),
      ],
    },
    // On macOS this is the app's Window menu (role "window"): AppKit adds the window list and, for document
    // windows, the tab commands (Show Previous Tab, Move Tab to New Window, Merge All Windows).
    mac
      ? { role: "window", submenu: [{ role: "minimize" }, { role: "zoom" }, { type: "separator" }, { role: "front" }] }
      : { label: "Window", submenu: [{ role: "minimize" }, { role: "zoom" }] },
    {
      role: "help",
      submenu: [
        item("Take the Tour", () => a.run("window.dispatchEvent(new Event('underleaf:take-tour'))")),
        { type: "separator" },
        link("Underleaf Help", "/help"),
        link("Release Notes", "https://github.com/underleafapp/underleaf/releases"),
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

/**
 * The system's text menu on a right-click (Electron shows none of its own): spelling suggestions,
 * Cut, Copy, Paste and Select All, and on macOS Look Up. Menus the page draws itself (the block
 * menu) cancel the event in the page, so this only opens for text and fields.
 */
export function textContextMenu(window: BrowserWindow, params: Electron.ContextMenuParams): void {
  const contents = window.webContents
  const template: MenuItemConstructorOptions[] = []
  if (params.misspelledWord) {
    for (const suggestion of params.dictionarySuggestions.slice(0, 5)) {
      template.push({ label: suggestion, click: () => contents.replaceMisspelling(suggestion) })
    }
    if (params.dictionarySuggestions.length === 0) template.push({ label: "No Guesses Found", enabled: false })
    template.push(
      { label: "Learn Spelling", click: () => contents.session.addWordToSpellCheckerDictionary(params.misspelledWord) },
      { type: "separator" },
    )
  }
  const selected = params.selectionText.trim()
  if (mac && selected && selected.length < 60) {
    template.push({ label: `Look Up “${selected.length > 24 ? `${selected.slice(0, 24)}…` : selected}”`, click: () => contents.showDefinitionForSelection() }, { type: "separator" })
  }
  if (params.linkURL && !params.linkURL.startsWith("underleaf://")) {
    template.push({ label: "Copy Link", click: () => clipboard.writeText(params.linkURL) }, { type: "separator" })
  }
  const flags = params.editFlags
  if (params.isEditable) {
    template.push(
      { role: "cut", enabled: flags.canCut },
      { role: "copy", enabled: flags.canCopy },
      { role: "paste", enabled: flags.canPaste },
      { type: "separator" },
      { role: "selectAll", enabled: flags.canSelectAll },
    )
  } else if (selected) {
    template.push({ role: "copy", enabled: flags.canCopy })
  }
  // macOS: share the selected text (Messages, Notes, Reminders…), as the system's text menu does.
  if (mac && selected) template.push({ type: "separator" }, { role: "shareMenu", label: "Share", sharingItem: { texts: [params.selectionText] } } as MenuItemConstructorOptions)
  while (template.at(-1)?.type === "separator") template.pop()
  if (template.length > 0) Menu.buildFromTemplate(template).popup({ window })
}
