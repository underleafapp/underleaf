/**
 * F6 and Shift+F6 move focus between the editor window's parts, as in other desktop apps: the header's buttons, the
 * page, the editing toolbar, the side panel and the outline. The page keeps Tab for indenting, so this (or Escape and
 * then Tab) is the way out of the text by keyboard (Help, Keyboard Shortcuts, and the page's own description say so).
 */
const REGIONS = [
  "header",
  "[data-slate-editor]",
  '[aria-label="Editing toolbar"]',
  'aside[aria-label="Document panel"]',
  'nav[aria-label="Document outline"]',
]

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]'

function visible(element: Element): boolean {
  const box = element.getBoundingClientRect()
  return box.width > 0 && box.height > 0 && getComputedStyle(element).visibility !== "hidden"
}

/** The regions on screen now, in order, each with what takes focus in it. */
export function focusRegions(root: ParentNode = document): HTMLElement[] {
  const found: HTMLElement[] = []
  for (const selector of REGIONS) {
    const region = Array.from(root.querySelectorAll<HTMLElement>(selector)).find(visible)
    if (!region) continue
    const target = region.matches("[data-slate-editor]") ? region : Array.from(region.querySelectorAll<HTMLElement>(FOCUSABLE)).find(visible)
    if (target) found.push(target)
  }
  return found
}

export function installRegionKeys(focusPage: () => void): () => void {
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "F6" || event.metaKey || event.ctrlKey || event.altKey) return
    if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return
    const targets = focusRegions()
    if (targets.length === 0) return
    event.preventDefault()
    const active = document.activeElement
    const at = targets.findIndex((target) => target === active || target.contains(active) || target.closest(REGIONS.join(","))?.contains(active))
    const next = targets[(at + (event.shiftKey ? -1 : 1) + targets.length) % targets.length]
    if (next.matches("[data-slate-editor]")) focusPage()
    else next.focus()
  }
  document.addEventListener("keydown", onKeyDown, true)
  return () => document.removeEventListener("keydown", onKeyDown, true)
}
