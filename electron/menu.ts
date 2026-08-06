import type { MenuItemConstructorOptions } from "electron"
import {
  MENU_INSERT_BLOCK_TYPES,
  type MenuAction,
  type MenuInsertBlockType,
} from "../src/lib/desktop-menu-actions.ts"

const INSERT_LABELS: Record<MenuInsertBlockType, string> = {
  cover: "Cover Page",
  toc: "Table of Contents",
  section: "Section",
  appendix: "Appendix",
  pagebreak: "Page Break",
  hr: "Divider",
  code: "Code Block",
  image: "Image",
  table: "Table",
  math: "Math",
  barchart: "Bar Chart",
  problem: "Problem",
}

export type MenuActionId = MenuAction | `insert-${MenuInsertBlockType}`

export function buildMenuTemplate(send: (action: string) => void): MenuItemConstructorOptions[] {
  const item = (id: MenuActionId, label: string, accelerator?: string): MenuItemConstructorOptions => ({
    id,
    label,
    ...(accelerator ? { accelerator } : {}),
    click: () => send(id),
  })

  const insertSubmenu: MenuItemConstructorOptions[] = MENU_INSERT_BLOCK_TYPES.map((type) =>
    item(`insert-${type}`, INSERT_LABELS[type]),
  )

  return [
    {
      label: "Underleaf",
      submenu: [
        { role: "about", label: "About Underleaf" },
        { type: "separator" },
        { role: "hide" },
        { role: "hideOthers" },
        { role: "unhide" },
        { type: "separator" },
        { role: "quit" },
      ],
    },
    {
      label: "File",
      submenu: [
        item("new-draft", "New Draft", "CmdOrCtrl+Alt+N"),
        { type: "separator" },
        item("open-file", "Open File…", "CmdOrCtrl+Alt+O"),
        { type: "separator" },
        item("save", "Save", "CmdOrCtrl+S"),
        item("save-as", "Save As…", "CmdOrCtrl+Shift+S"),
        { type: "separator" },
        item("export-pdf", "Export PDF", "CmdOrCtrl+Return"),
        item("download-pdf", "Download PDF", "CmdOrCtrl+Shift+Return"),
        { type: "separator" },
        { role: "close", label: "Close Window" },
      ],
    },
    {
      label: "Edit",
      submenu: [
        item("undo", "Undo", "CmdOrCtrl+Z"),
        item("redo", "Redo", "CmdOrCtrl+Shift+Z"),
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
        { type: "separator" },
        item("version-history", "Version History", "CmdOrCtrl+Alt+Y"),
        { type: "separator" },
        item("start-selection", "Start Block Selection", "CmdOrCtrl+Shift+A"),
        item("select-all", "Select All Blocks"),
        item("deselect-all", "Deselect All Blocks"),
        item("delete-selected", "Delete Selected Blocks"),
      ],
    },
    {
      label: "View",
      submenu: [
        { role: "togglefullscreen" },
        { type: "separator" },
        {
          label: "Theme",
          submenu: [
            item("theme-light", "Light"),
            item("theme-dark", "Dark"),
            item("theme-system", "System"),
          ],
        },
        { type: "separator" },
        item("show-blocks-toolbar", "Show Blocks Toolbar"),
        item("show-source-tab", "Show Source Tab"),
        item("show-agent-tab", "Show Agent Tab"),
      ],
    },
    {
      label: "Document",
      submenu: [
        item("page-numbers", "Page Numbers"),
        item("header", "Header"),
        item("footer", "Footer"),
        item("syntax-highlighting", "Syntax Highlighting"),
        item("line-numbers", "Line Numbers"),
      ],
    },
    {
      label: "Insert",
      submenu: insertSubmenu,
    },
    {
      label: "Help",
      submenu: [
        item("help-center", "Help Center", "CmdOrCtrl+/"),
        { type: "separator" },
        item("getting-started", "Getting Started"),
        item("block-types", "Block Types Guide"),
        item("keyboard-shortcuts", "Keyboard Shortcuts"),
        { type: "separator" },
        item("check-for-updates", "Check for Updates…"),
        { type: "separator" },
        item("about", "About Underleaf"),
      ],
    },
  ]
}

export function collectMenuActionIds(items: MenuItemConstructorOptions[]): string[] {
  const ids: string[] = []
  for (const entry of items) {
    if (typeof entry.id === "string") ids.push(entry.id)
    if (Array.isArray(entry.submenu)) ids.push(...collectMenuActionIds(entry.submenu))
  }
  return ids
}
