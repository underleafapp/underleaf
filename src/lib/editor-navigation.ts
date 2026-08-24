import { useDraftStore } from "@/lib/draft-store"

export type CaretTarget = "start" | "end" | number

export function setCaretPosition(element: HTMLElement, caret?: CaretTarget): void {
  if (caret === undefined) return

  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    const len = element.value.length
    if (caret === "start") {
      element.setSelectionRange(0, 0)
    } else if (caret === "end") {
      element.setSelectionRange(len, len)
    } else if (typeof caret === "number") {
      const pos = Math.min(len, Math.max(0, caret))
      element.setSelectionRange(pos, pos)
    }
    return
  }

  // Check for ProseMirror / TipTap editor instance first to preserve transactional state
  const pmElement = element.classList.contains("ProseMirror")
    ? element
    : (element.querySelector<HTMLElement>(".ProseMirror") ?? element)

  const editor = (pmElement as any)?.editor ?? (element as any).editor
  const editorView = (pmElement as any)?.editorView ?? (element as any).editorView ?? editor?.view

  if (editor && typeof editor.commands?.focus === "function") {
    if (caret === "start") {
      editor.commands.focus("start")
      return
    }
    if (caret === "end") {
      editor.commands.focus("end")
      return
    }
    if (typeof caret === "number") {
      const docSize = editor.state?.doc?.content?.size ?? 0
      const targetPos = Math.max(1, Math.min(caret + 1, docSize))
      editor.commands.focus(targetPos)
      return
    }
  }

  if (editorView && editorView.state && typeof editorView.dispatch === "function") {
    const { state, dispatch } = editorView
    const docSize = state.doc.content.size
    let targetPos: number
    if (caret === "start") targetPos = 1
    else if (caret === "end") targetPos = Math.max(1, docSize - 1)
    else targetPos = Math.max(1, Math.min(caret + 1, docSize))

    editorView.focus()
    try {
      const sel = (state.selection.constructor as any).near(state.doc.resolve(targetPos))
      dispatch(state.tr.setSelection(sel))
      return
    } catch {
      // Fallback to DOM range
    }
  }

  // Handle generic contenteditable / native Range fallback
  const editable = element.isContentEditable
    ? element
    : (element.querySelector<HTMLElement>("[contenteditable='true']") ?? element)

  if (editable.isContentEditable || editable.getAttribute("contenteditable") === "true") {
    const selection = window.getSelection()
    if (!selection) return
    const range = document.createRange()

    if (caret === "start") {
      range.selectNodeContents(editable)
      range.collapse(true)
      selection.removeAllRanges()
      selection.addRange(range)
    } else if (caret === "end") {
      range.selectNodeContents(editable)
      range.collapse(false)
      selection.removeAllRanges()
      selection.addRange(range)
    } else if (typeof caret === "number") {
      let currentOffset = 0
      let targetNode: Node | null = null
      let targetOffset = 0

      const walk = (node: Node) => {
        if (targetNode) return
        if (node.nodeType === Node.TEXT_NODE) {
          const textLen = node.textContent?.length ?? 0
          if (currentOffset + textLen >= caret) {
            targetNode = node
            targetOffset = caret - currentOffset
            return
          }
          currentOffset += textLen
        } else {
          for (let i = 0; i < node.childNodes.length; i++) {
            walk(node.childNodes[i])
          }
        }
      }
      walk(editable)

      if (targetNode) {
        range.setStart(targetNode, targetOffset)
        range.collapse(true)
        selection.removeAllRanges()
        selection.addRange(range)
      } else {
        range.selectNodeContents(editable)
        range.collapse(false)
        selection.removeAllRanges()
        selection.addRange(range)
      }
    }
  }
}

export function navigateToEditorBlock(blockId: string, caret?: CaretTarget): void {
  useDraftStore.getState().setSelectedId(blockId)
  window.dispatchEvent(new CustomEvent("underleaf:navigate-block", { detail: { blockId } }))
  focusEditorBlock(blockId, caret, "center")
}

export function focusEditorBlock(
  blockId: string,
  caret?: CaretTarget,
  scrollMode: "nearest" | "center" | "none" = "nearest",
): void {
  requestAnimationFrame(() => {
    const element = Array.from(document.querySelectorAll<HTMLElement>("[data-editor-block-id]"))
      .find((candidate) => candidate.dataset.editorBlockId === blockId)
    if (!element) return
    element.tabIndex = -1
    if (scrollMode !== "none") {
      element.scrollIntoView({ block: scrollMode, behavior: "smooth" })
    }
    const primaryContainer = element.querySelector<HTMLElement>("[data-editor-primary]")
    const primaryEditor = primaryContainer?.matches("textarea, input, [contenteditable='true']")
      ? primaryContainer
      : primaryContainer?.querySelector<HTMLElement>("textarea, input, [contenteditable='true']")
    const firstEditor = element.querySelector<HTMLElement>("textarea, input:not([type='hidden']), [contenteditable='true'], button, [tabindex]:not([tabindex='-1'])")
    const focusTarget = primaryEditor ?? firstEditor ?? element
    focusTarget.focus({ preventScroll: true })
    setCaretPosition(focusTarget, caret)
  })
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
