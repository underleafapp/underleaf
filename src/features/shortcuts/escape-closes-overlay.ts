/**
 * Escape closes whatever is open on top: a dialog, a sheet, a popover or a menu.
 *
 * The overlay components close themselves on Escape. This is the net under them:
 * when the key reaches the window unhandled and the same overlay is still open a
 * moment later (focus was on the page or in a frame, or the overlay was built
 * without a handler), it is closed the way a click would close it. It never
 * acts when something else took the key (a field cancelling its edit, the editor
 * leaving a selection), and an overlay that has already begun closing is left alone.
 */

const OVERLAY = [
  '[data-slot="dialog-content"]',
  '[data-slot="sheet-content"]',
  '[data-slot="alert-dialog-content"]',
  '[data-slot="popover-content"]',
  '[data-slot="dropdown-menu-content"]',
  '[data-slot="context-menu-content"]',
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[role="menu"]',
].join(", ")

const CLOSE_BUTTON = '[data-slot="dialog-close"], [data-slot="sheet-close"], button[aria-label="Close"]'
const SETTLE_MS = 60

/** The open overlays, the one on top last. */
function openOverlays(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(OVERLAY)).filter(
    (node) => node.isConnected && !node.hasAttribute("data-closed") && !node.hasAttribute("data-ending-style") && node.getAttribute("aria-hidden") !== "true" && (node.hasAttribute("data-open") || node.matches('[role="dialog"], [role="alertdialog"], [role="menu"]')),
  )
}

function triggerFor(overlay: HTMLElement): HTMLElement | null {
  const id = overlay.id
  const candidates = Array.from(document.querySelectorAll<HTMLElement>('[aria-expanded="true"][aria-haspopup], [aria-expanded="true"][data-popup-open], [data-popup-open]'))
  if (id) {
    const owned = candidates.find((node) => node.getAttribute("aria-controls") === id)
    if (owned) return owned
  }
  return candidates.find((node) => node.hasAttribute("data-popup-open")) ?? null
}

/** Closes the top overlay as a click would; false when none is open. */
function closeTopOverlay(): boolean {
  const top = openOverlays().at(-1)
  if (!top) return false
  const close = top.querySelector<HTMLElement>(CLOSE_BUTTON)
  if (close) { close.click(); return true }
  const trigger = triggerFor(top)
  if (trigger) { trigger.click(); return true }
  return false
}

export function installEscapeClosesOverlay(): () => void {
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return
    const before = openOverlays().at(-1)
    if (!before) return
    window.setTimeout(() => {
      const after = openOverlays().at(-1)
      if (after && after === before) closeTopOverlay()
    }, SETTLE_MS)
  }
  // Bubble phase on the window: after the overlays' own listeners on the document.
  window.addEventListener("keydown", onKeyDown)
  return () => window.removeEventListener("keydown", onKeyDown)
}
