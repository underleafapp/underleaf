import { useDraftStore } from "@/lib/draft-store"

export function navigateToEditorBlock(blockId: string): void {
  useDraftStore.getState().setSelectedId(blockId)
  window.dispatchEvent(new CustomEvent("underleaf:navigate-block", { detail: { blockId } }))
  focusEditorBlock(blockId)
}

export function focusEditorBlock(blockId: string): void {
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const element = Array.from(document.querySelectorAll<HTMLElement>("[data-editor-block-id]"))
      .find((candidate) => candidate.dataset.editorBlockId === blockId)
    if (!element) return
    element.tabIndex = -1
    element.scrollIntoView({ block: "center", behavior: "smooth" })
    const primaryContainer = element.querySelector<HTMLElement>("[data-editor-primary]")
    const primaryEditor = primaryContainer?.matches("textarea, input, [contenteditable='true']")
      ? primaryContainer
      : primaryContainer?.querySelector<HTMLElement>("textarea, input, [contenteditable='true']")
    const firstEditor = element.querySelector<HTMLElement>("textarea, input:not([type='hidden']), [contenteditable='true'], button, [tabindex]:not([tabindex='-1'])")
    const focusTarget = primaryEditor ?? firstEditor ?? element
    focusTarget.focus({ preventScroll: true })
  }))
}

export function subscribeToEditorNavigation(onNavigate: (blockId: string) => void): () => void {
  const listener = (event: Event) => {
    if (!(event instanceof CustomEvent)) return
    const blockId = (event.detail as { blockId?: unknown } | null)?.blockId
    if (typeof blockId === "string" && blockId) onNavigate(blockId)
  }
  window.addEventListener("underleaf:navigate-block", listener)
  return () => window.removeEventListener("underleaf:navigate-block", listener)
}
