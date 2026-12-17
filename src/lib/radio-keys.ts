import type { KeyboardEvent } from "react"

/**
 * Arrow keys in a `role="radiogroup"` of buttons, as in a native radio group: move to the next or previous option and
 * choose it. Put on the group's element; options are its `[role="radio"]` descendants.
 */
export function radioArrowKeys(event: KeyboardEvent<HTMLElement>): void {
  const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0
  if (!step) return
  const options = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]:not([disabled])'))
  if (options.length === 0) return
  event.preventDefault()
  const at = options.findIndex((option) => option === document.activeElement || option.contains(document.activeElement))
  const next = options[(Math.max(at, 0) + (at < 0 && step > 0 ? 0 : step) + options.length) % options.length]
  next.focus()
  next.click()
}
