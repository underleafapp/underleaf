import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { app, screen, type BrowserWindow, type Rectangle } from "electron"

// Remembers the window's size and place between launches.

interface SavedState { bounds: Rectangle, maximized: boolean }

const file = () => path.join(app.getPath("userData"), "window-state.json")

export function loadWindowState(): SavedState | undefined {
  try {
    const state = JSON.parse(readFileSync(file(), "utf8")) as SavedState
    const { x, y, width, height } = state.bounds
    if (![x, y, width, height].every(Number.isFinite)) return undefined
    // Forget a place on a display that is no longer connected.
    const visible = screen.getAllDisplays().some(({ workArea: area }) =>
      x < area.x + area.width && x + width > area.x && y < area.y + area.height && y + height > area.y)
    return visible ? state : undefined
  } catch {
    return undefined
  }
}

export function trackWindowState(window: BrowserWindow): void {
  let timer: NodeJS.Timeout | undefined
  const save = () => {
    if (window.isDestroyed() || window.isMinimized() || window.isFullScreen()) return
    const state: SavedState = { bounds: window.isMaximized() ? window.getNormalBounds() : window.getBounds(), maximized: window.isMaximized() }
    try { writeFileSync(file(), JSON.stringify(state)) } catch { /* not worth interrupting anyone over */ }
  }
  const later = () => { clearTimeout(timer); timer = setTimeout(save, 400) }
  window.on("resize", later)
  window.on("move", later)
  window.on("close", () => { clearTimeout(timer); save() })
}
