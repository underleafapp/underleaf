export function isEditingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return true
  for (let el: HTMLElement | null = target; el; el = el.parentElement) {
    const attr = el.getAttribute("contenteditable")
    if (attr !== null) {
      if (attr === "true" || attr === "" || attr === "plaintext-only") return true
      if (attr === "false") return false
    } else {
      const prop = (el as HTMLElement & { contentEditable?: unknown }).contentEditable
      if (prop === "true" || prop === "plaintext-only") return true
    }
  }
  return false
}
