import path from "node:path"
import type { MenuItemConstructorOptions } from "electron"
import {
  DESKTOP_MENU_ACTION_CATALOG,
  MENU_INSERT_BLOCK_CATALOG,
  type DesktopMenuAction,
  type DesktopMenuSection,
  type MenuAction,
  type MenuInsertBlockType,
} from "../src/lib/desktop-menu-actions.ts"

export type MenuActionId = MenuAction | `insert-${MenuInsertBlockType}`

export interface MenuTemplateOptions {
  /** Checked state keyed by menu item id, applied to checkbox/radio items. */
  state?: Record<string, boolean>
  /** Recently opened document paths, shown under File → Open Recent. */
  recents?: string[]
  onOpenRecent?: (filePath: string) => void
  onClearRecents?: () => void
}

type NativeActionOptions = Pick<MenuItemConstructorOptions, "accelerator" | "role">
type BeforeAction = (action: DesktopMenuAction) => MenuItemConstructorOptions[]
type AfterAction = (action: DesktopMenuAction) => MenuItemConstructorOptions[]
type IncludeAction = (action: DesktopMenuAction) => boolean

/** Electron-specific presentation only; labels and IDs come from the shared catalog. */
const NATIVE_ACCELERATORS: Partial<Record<MenuAction, string>> = {
  "new-draft": "CmdOrCtrl+Alt+N",
  "open-file": "CmdOrCtrl+Alt+O",
  save: "CmdOrCtrl+S",
  "save-as": "CmdOrCtrl+Shift+S",
  "export-pdf": "CmdOrCtrl+Return",
  "download-pdf": "CmdOrCtrl+Shift+Return",
  undo: "CmdOrCtrl+Z",
  redo: "CmdOrCtrl+Shift+Z",
  "version-history": "CmdOrCtrl+Alt+Y",
  "start-selection": "CmdOrCtrl+Shift+A",
  "help-center": "CmdOrCtrl+/",
}

function actionDefinition(id: MenuAction): DesktopMenuAction {
  const definition = DESKTOP_MENU_ACTION_CATALOG.find((entry) => entry.id === id)
  if (!definition) throw new Error(`Unknown desktop menu action: ${id}`)
  return definition
}

function actionItem(
  id: MenuAction,
  send: (action: string) => void,
  opts: MenuTemplateOptions,
  native: NativeActionOptions = {},
): MenuItemConstructorOptions {
  const action = actionDefinition(id)
  const common = {
    id: action.id,
    label: action.label,
    ...native,
    ...(NATIVE_ACCELERATORS[action.id] ? { accelerator: NATIVE_ACCELERATORS[action.id] } : {}),
    click: () => send(action.id),
  }
  if (action.kind === "checkbox") return { ...common, type: "checkbox", checked: opts.state?.[action.id] ?? false }
  if (action.kind === "radio") return { ...common, type: "radio", checked: opts.state?.[action.id] ?? false }
  return common
}

function sectionItems(
  section: DesktopMenuSection,
  send: (action: string) => void,
  opts: MenuTemplateOptions,
  beforeAction?: BeforeAction,
  afterAction?: AfterAction,
  includeAction: IncludeAction = () => true,
): MenuItemConstructorOptions[] {
  const items: MenuItemConstructorOptions[] = []
  for (const action of DESKTOP_MENU_ACTION_CATALOG.filter((entry) => entry.section === section && includeAction(entry))) {
    if ("separatorBefore" in action && action.separatorBefore) items.push({ type: "separator" })
    if (beforeAction) items.push(...beforeAction(action))
    items.push(actionItem(action.id, send, opts))
    if (afterAction) items.push(...afterAction(action))
  }
  return items
}

function recentItems(opts: MenuTemplateOptions): MenuItemConstructorOptions[] | undefined {
  if (!opts.recents || opts.recents.length === 0) return undefined
  return [
    ...opts.recents.slice(0, 5).map((filePath) => ({
      label: path.basename(filePath),
      click: () => opts.onOpenRecent?.(filePath),
    })),
    { type: "separator" as const },
    { label: "Clear Recent Documents", click: () => opts.onClearRecents?.() },
  ]
}

export function buildMenuTemplate(
  send: (action: string) => void,
  opts: MenuTemplateOptions = {},
): MenuItemConstructorOptions[] {
  const recents = recentItems(opts)
  const fileItems = sectionItems("file", send, opts, undefined, (action) =>
    "after" in action && action.after === "open-recent" && recents ? [{ label: "Open Recent", submenu: recents }] : [],
  )
  const editItems = sectionItems("edit", send, opts, (action) =>
    "beforeNativeRoles" in action && action.beforeNativeRoles === "clipboard"
      ? [
          { role: "cut" },
          { role: "copy" },
          { role: "paste" },
          { role: "selectAll" },
          { type: "separator" },
        ]
      : [],
  )
  const themeItems = DESKTOP_MENU_ACTION_CATALOG
    .filter((action) => action.section === "view" && "group" in action && action.group === "theme")
    .map((action) => actionItem(action.id, send, opts))
  const viewItems = [
    { role: "togglefullscreen" as const },
    { type: "separator" as const },
    { label: "Theme", submenu: themeItems },
    ...sectionItems("view", send, opts, undefined, undefined, (action) => !("group" in action && action.group === "theme")),
  ]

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
      submenu: [...fileItems, { type: "separator" }, { role: "close", label: "Close Window" }],
    },
    {
      label: "Edit",
      submenu: editItems,
    },
    {
      label: "View",
      submenu: viewItems,
    },
    {
      label: "Document",
      submenu: sectionItems("document", send, opts),
    },
    {
      label: "Insert",
      submenu: MENU_INSERT_BLOCK_CATALOG.map(({ type, label }) => ({
        id: `insert-${type}`,
        label,
        click: () => send(`insert-${type}`),
      })),
    },
    {
      label: "Help",
      submenu: sectionItems("help", send, opts),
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
  return DESKTOP_MENU_ACTION_CATALOG.some((action) => action.id === id)
}
