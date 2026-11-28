/**
 * Underleaf.app draws the page under a transparent title bar. The app marks
 * the page (`window.__UNDERLEAF_APP__`, `html.mac-app`); headers leave room
 * for the traffic lights with the `mac-app:` variant and mark empty space
 * with `data-app-drag`, which moves the window (double-click zooms it) as a
 * title bar would.
 */
type WindowBridge = { postMessage(message: unknown): void }

function bridge(): WindowBridge | undefined {
  return (window as { webkit?: { messageHandlers?: { underleafWindow?: WindowBridge } } }).webkit?.messageHandlers?.underleafWindow
}

const INTERACTIVE = "button, a, input, textarea, select, label, [contenteditable=''], [contenteditable='true'], [role='button'], [role='menuitem'], [role='tab'], [data-no-drag]"

function inDragRegion(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  return target.closest("[data-app-drag]") !== null && target.closest(INTERACTIVE) === null
}

export function installMacAppChrome(): void {
  if (typeof window === "undefined" || typeof (window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__ !== "object") return
  document.documentElement.classList.add("mac-app")
  const native = bridge()
  if (!native) return
  window.addEventListener("mousedown", (event) => {
    if (event.button !== 0 || event.detail > 1 || !inDragRegion(event.target)) return
    event.preventDefault()
    native.postMessage("drag")
  })
  window.addEventListener("dblclick", (event) => {
    if (inDragRegion(event.target)) native.postMessage("zoom")
  })
}
