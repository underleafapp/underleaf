import { useDraftStore } from "@/lib/draft-store"

export function navigateToEditorBlock(blockId: string): void {
  useDraftStore.getState().setSelectedId(blockId)
  window.dispatchEvent(new CustomEvent("underleaf:navigate-block", { detail: { blockId } }))
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const element = Array.from(document.querySelectorAll<HTMLElement>("[data-editor-block-id]"))
      .find((candidate) => candidate.dataset.editorBlockId === blockId)
    if (!element) return
    element.tabIndex = -1
    element.focus({ preventScroll: true })
    element.scrollIntoView({ block: "center", behavior: "smooth" })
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
