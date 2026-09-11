import path from "node:path"
import type { MenuItemConstructorOptions } from "electron"
import {
  DESKTOP_MENU_ACTION_IDS,
  MENU_INSERT_BLOCK_TYPES,
  type MenuAction,
  type MenuInsertBlockType,
} from "../src/lib/desktop-menu-actions.ts"

const INSERT_LABELS: Record<MenuInsertBlockType, string> = {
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
  mermaid: "Mermaid Diagram",
  drawing: "Drawing",
}

export type MenuActionId = MenuAction | `insert-${MenuInsertBlockType}`

export interface MenuTemplateOptions {
  /** Checked state keyed by menu item id, applied to checkbox/radio items. */
  state?: Record<string, boolean>
  /** Recently opened document paths, shown under File → Open Recent. */
  recents?: string[]
  onOpenRecent?: (filePath: string) => void
  onClearRecents?: () => void
}

export function buildMenuTemplate(
  send: (action: string) => void,
  opts: MenuTemplateOptions = {},
): MenuItemConstructorOptions[] {
  const item = (id: MenuActionId, label: string, accelerator?: string): MenuItemConstructorOptions => ({
    id,
    label,
    ...(accelerator ? { accelerator } : {}),
    click: () => send(id),
  })

  const toggle = (id: MenuActionId, label: string, accelerator?: string): MenuItemConstructorOptions => ({
    id,
    label,
    type: "checkbox",
    checked: opts.state?.[id] ?? false,
    ...(accelerator ? { accelerator } : {}),
    click: () => send(id),
  })

  const themeItem = (id: MenuActionId, label: string): MenuItemConstructorOptions => ({
    id,
    label,
    type: "radio",
    checked: opts.state?.[id] ?? false,
    click: () => send(id),
  })

  const insertSubmenu: MenuItemConstructorOptions[] = MENU_INSERT_BLOCK_TYPES.map((type) =>
    item(`insert-${type}`, INSERT_LABELS[type]),
  )

  const recentSubmenu: MenuItemConstructorOptions[] | undefined =
    opts.recents && opts.recents.length > 0
      ? [
          ...opts.recents.slice(0, 5).map((filePath) => ({
            label: path.basename(filePath),
            click: () => opts.onOpenRecent?.(filePath),
          })),
          { type: "separator" as const },
          { label: "Clear Recent Documents", click: () => opts.onClearRecents?.() },
        ]
      : undefined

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
        ...(recentSubmenu ? [{ label: "Open Recent", submenu: recentSubmenu }] : []),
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
            themeItem("theme-light", "Light"),
            themeItem("theme-dark", "Dark"),
            themeItem("theme-system", "System"),
          ],
        },
        { type: "separator" },
        toggle("show-blocks-toolbar", "Show Blocks Toolbar"),
        toggle("toggle-preview", "Show PDF Preview"),
        toggle("show-source-tab", "Show Source Tab"),
        toggle("show-agent-tab", "Show Agent Tab"),
      ],
    },
    {
      label: "Document",
      submenu: [
        toggle("page-numbers", "Page Numbers"),
        toggle("header", "Header"),
        toggle("footer", "Footer"),
        toggle("syntax-highlighting", "Syntax Highlighting"),
        toggle("line-numbers", "Line Numbers"),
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

/** Testable guard used by menu construction and contract checks. */
export function isRendererMenuAction(id: string): boolean {
  return DESKTOP_MENU_ACTION_IDS.has(id)
}
