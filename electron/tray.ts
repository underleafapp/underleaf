import type { MenuItemConstructorOptions } from "electron"

export interface TrayLike {
  setToolTip(tip: string): void
  setContextMenu(menu: MenuItemConstructorOptions[]): void
  on(event: "click", listener: () => void): void
  destroy(): void
}

export interface TrayDeps {
  /** Creates the tray from a prepared icon; receives the tooltip. */
  create(icon: unknown, tooltip: string): TrayLike
  icon: unknown
  /** Forwards an action id over the existing menu-action channel. */
  send(action: string): void
  showWindow(): void
  quit(): void
}

export function buildTrayMenu(
  send: (action: string) => void,
  showWindow: () => void,
  quit: () => void,
): MenuItemConstructorOptions[] {
  return [
    { label: "Show Underleaf", click: showWindow },
    { type: "separator" },
    { label: "New Draft", click: () => send("new-draft") },
    { label: "Open…", click: () => send("open-file") },
    { type: "separator" },
    { label: "Quit Underleaf", click: quit },
  ]
}

export function setupTray(deps: TrayDeps): TrayLike {
  const tray = deps.create(deps.icon, "Underleaf")
  tray.setContextMenu(buildTrayMenu(deps.send, deps.showWindow, deps.quit))
  tray.on("click", deps.showWindow)
  return tray
}
