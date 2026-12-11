/**
 * Menus and confirmations drawn by the operating system. In the desktop app a
 * right-click or a menu button opens a real system menu (the app's
 * `native_menu`, `apps/tauri/src-tauri/src/popup.rs`) and a question such as
 * "Delete for good?" is a system alert. Outside the app, or in an older app,
 * callers keep their page menus and `window.confirm`.
 */
import { desktopApp } from "@/lib/desktop-app"

export type NativeMenuItem =
  | { separator: true }
  | {
    separator?: false
    /** Returned when the row is chosen; defaults to the label. */
    id?: string
    label: string
    disabled?: boolean
    /** Draws a check mark beside the row (true) or leaves room for one (false). */
    checked?: boolean
    /** Shown at the end of the row, in Tauri's form ("CmdOrCtrl+D"); see `shortcutAccelerator`. */
    accelerator?: string
    /** A non-empty list makes the row a submenu. */
    items?: NativeMenuItem[]
  }

/** A menu row that runs `run` when chosen, or a submenu of rows. */
export type NativeMenuAction = Omit<Exclude<NativeMenuItem, { separator: true }>, "id" | "items"> & { run?: () => void; items?: NativeMenuEntry[] }
export type NativeMenuEntry = { separator: true } | NativeMenuAction

export function hasNativeMenus(): boolean {
  return typeof desktopApp()?.native?.menu === "function"
}

const KEY_NAMES: Record<string, string> = {
  "⌘": "CmdOrCtrl", "⌥": "Alt", "⇧": "Shift", "⌃": "Ctrl",
  "↑": "Up", "↓": "Down", "←": "Left", "→": "Right",
  "⌫": "Backspace", "⌦": "Delete", "↵": "Enter", "\\": "Backslash",
}

/** Turns the page's shortcut text ("⌘D", "⌥⇧↑", "Ctrl+E") into an accelerator the system menu shows. */
export function shortcutAccelerator(shortcut: string | undefined): string | undefined {
  if (!shortcut) return undefined
  const parts = shortcut.includes("+") && !shortcut.endsWith("+")
    ? shortcut.split("+")
    : Array.from(shortcut)
  const keys = parts.map((part) => KEY_NAMES[part] ?? (part === "Ctrl" ? "CmdOrCtrl" : part.toUpperCase()))
  return keys.length > 0 && keys.every((key) => key.length > 0) ? keys.join("+") : undefined
}

/** Where a menu opens: a point in the window, or under an element (a menu button). */
export type NativeMenuAnchor = { x: number; y: number } | Element | null | undefined

function anchorPoint(anchor: NativeMenuAnchor): { x?: number; y?: number } {
  if (!anchor) return {}
  if (anchor instanceof Element) {
    const rect = anchor.getBoundingClientRect()
    return { x: Math.round(rect.left), y: Math.round(rect.bottom + 4) }
  }
  return { x: Math.round(anchor.x), y: Math.round(anchor.y) }
}

/**
 * Shows a system menu and runs the chosen row. Ids are numbered here, so rows
 * need only a label and `run`. Resolves once the menu closes (on Linux, never
 * for a dismissed menu: do nothing after it that has to happen).
 */
export async function showNativeMenu(entries: NativeMenuEntry[], anchor?: NativeMenuAnchor): Promise<boolean> {
  const menu = desktopApp()?.native?.menu
  if (!menu) return false
  const actions = new Map<string, () => void>()
  let next = 0
  const describe = (list: NativeMenuEntry[]): NativeMenuItem[] => list.map((entry) => {
    if (entry.separator) return { separator: true }
    const { run, items, ...row } = entry
    if (items && items.length > 0) return { ...row, items: describe(items) }
    const id = String(next++)
    if (run) actions.set(id, run)
    return { ...row, id }
  })
  const items = describe(entries)
  const { x, y } = anchorPoint(anchor)
  const chosen = await menu(items, x, y).catch(() => null)
  if (chosen !== null) actions.get(chosen)?.()
  return true
}

/** Asks a yes or no question: a system alert in the app, `window.confirm` elsewhere. */
export async function confirmAction(request: { title: string; message: string; confirm?: string; destructive?: boolean }): Promise<boolean> {
  const confirm = desktopApp()?.native?.confirm
  if (confirm) {
    try {
      return await confirm(request)
    } catch {
      // An app without the command: fall through to the page's own question.
    }
  }
  return window.confirm(`${request.title}\n\n${request.message}`)
}
