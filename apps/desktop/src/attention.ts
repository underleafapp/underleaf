/**
 * Getting the person's attention the way the platform does when an agent needs them or finishes while
 * they are in another app: a count on the Dock icon (macOS), launcher (Linux, Unity's launcher API) or
 * taskbar button (Windows, an overlay badge) for the commands waiting for an answer, a bounce or a
 * flashing taskbar button, and a system notification (a toast on Windows) that brings the window back.
 */
import { app, BrowserWindow, nativeImage, Notification, type NativeImage } from "electron"

const mac = process.platform === "darwin"
const windows = process.platform === "win32"

/** Commands an agent is waiting to run, by approval id, with the window that asked. */
const waiting = new Map<string, { session: string }>()

/** A 16 px red dot with a white ring, for the taskbar button's overlay on Windows. */
let dot: NativeImage | null = null
function overlayDot(): NativeImage {
  if (dot) return dot
  const size = 16
  const pixels = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2)
      const i = (y * size + x) * 4
      // BGRA
      if (d <= 6) pixels.set([0x30, 0x3b, 0xff, 0xff], i)
      else if (d <= 7.5) pixels.set([0xff, 0xff, 0xff, 0xff], i)
    }
  }
  dot = nativeImage.createFromBitmap(pixels, { width: size, height: size })
  return dot
}

function updateBadge(): void {
  const count = waiting.size
  if (windows) {
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) window.setOverlayIcon(count ? overlayDot() : null, count ? `${count} waiting for you` : "")
    }
    return
  }
  // macOS draws the number on the Dock icon; on Linux Unity-style launchers do (with desktopName set).
  try {
    app.setBadgeCount(count)
  } catch {
    // not supported here
  }
}

function applicationIsActive(): boolean {
  return BrowserWindow.getAllWindows().some((window) => !window.isDestroyed() && window.isFocused())
}

function nudge(window: BrowserWindow | null): void {
  if (applicationIsActive()) return
  if (mac) app.dock?.bounce("informational")
  else window?.flashFrame(true)
}

/** Shows a notification that brings `window` back when clicked. */
export function notify(title: string, body: string, window: BrowserWindow | null): void {
  if (applicationIsActive() || !Notification.isSupported()) return
  const note = new Notification({ title, body, silent: false })
  note.on("click", () => {
    if (!window || window.isDestroyed()) return
    if (window.isMinimized()) window.restore()
    window.show()
    window.focus()
  })
  note.show()
}

/** An agent asks to run a command (`agents-approval`). */
export function approvalAsked(payload: { id?: unknown; session?: unknown; command?: unknown }, window: BrowserWindow | null): void {
  const id = String(payload.id ?? "")
  if (!id) return
  waiting.set(id, { session: String(payload.session ?? "") })
  updateBadge()
  nudge(window)
  const command = String(payload.command ?? "").split("\n")[0]!.slice(0, 120)
  notify("An agent wants to run a command", command || "Open Underleaf to allow or refuse it.", window)
}

/** The question was answered, cancelled or timed out (`agents-approval-closed`). */
export function approvalClosed(payload: { id?: unknown }): void {
  if (waiting.delete(String(payload.id ?? ""))) updateBadge()
}

/** An agent's turn ended while the person may be elsewhere. */
export function agentFinished(window: BrowserWindow | null, failed: boolean): void {
  if (applicationIsActive()) return
  const title = window && !window.isDestroyed() ? window.getTitle() : "Underleaf"
  nudge(window)
  notify(failed ? "The agent stopped" : "The agent is done", failed ? `Its turn in ${title} ended with an error.` : `It finished its turn in ${title}.`, window)
}

/** The number on the badge, for tests. */
export function waitingCount(): number {
  return waiting.size
}

/** Stops a flashing taskbar button once the window is back in front (Windows and Linux). */
export function windowFocused(window: BrowserWindow): void {
  if (!mac) window.flashFrame(false)
}
