import type { CommandBus } from "./command-bus"

export const RENDERER_MENU_ACTION_EVENT = "underleaf:menu-action"

export interface MenuCommandTarget {
  addEventListener(type: typeof RENDERER_MENU_ACTION_EVENT, listener: (event: Event) => void): void
  removeEventListener(type: typeof RENDERER_MENU_ACTION_EVENT, listener: (event: Event) => void): void
}

/** Translate Electron's stable menu action names into canonical command IDs. */
export const MENU_COMMAND_IDS: Readonly<Record<string, string>> = {
  save: "editor.save",
  undo: "editor.undo",
  redo: "editor.redo",
  "version-history": "editor.version-history",
  "export-pdf": "editor.export-pdf",
  "toggle-preview": "editor.view-pdf",
}

export function resolveMenuCommandId(action: string): string {
  return MENU_COMMAND_IDS[action] ?? action
}

export function installMenuCommandAdapter(
  bus: CommandBus,
  target: MenuCommandTarget | null = typeof window !== "undefined" ? window : null,
): () => void {
  if (!target) return () => undefined
  const handleMenuAction = (event: Event) => {
    const action = (event as CustomEvent<unknown>).detail
    if (typeof action === "string") bus.execute(resolveMenuCommandId(action))
  }
  target.addEventListener(RENDERER_MENU_ACTION_EVENT, handleMenuAction)
  return () => target.removeEventListener(RENDERER_MENU_ACTION_EVENT, handleMenuAction)
}
