import type { BaseRange } from "slate"
import { CursorEditor, relativeRangeToSlateRange, type CursorState } from "@slate-yjs/core"

/** Presence data every person in a room publishes alongside their selection. */
export interface CursorData extends Record<string, unknown> {
  name: string
  color: string
}

export interface RemoteCursor {
  clientId: number
  name: string
  color: string
  /** Where the person's selection is, in this editor's current tree. */
  range: BaseRange
}

export interface CursorRect {
  top: number
  left: number
  width: number
  height: number
}

export interface RemoteCursorBox {
  clientId: number
  name: string
  color: string
  caret: CursorRect
  selection: CursorRect[]
}

const FALLBACK_COLOR = "#2563eb"

/**
 * Teammates' selections, resolved against the local tree. A selection whose
 * anchor or focus no longer exists (the block was deleted) is dropped.
 */
export function remoteCursors(editor: CursorEditor<CursorData>): RemoteCursor[] {
  const states = CursorEditor.cursorStates(editor) as Record<string, CursorState<CursorData>>
  const cursors: RemoteCursor[] = []
  for (const [clientId, state] of Object.entries(states)) {
    if (!state.relativeSelection) continue
    let range: BaseRange | null = null
    try {
      range = relativeRangeToSlateRange(editor.sharedRoot, editor, state.relativeSelection)
    } catch {
      range = null
    }
    if (!range) continue
    const data = (state.data ?? {}) as Partial<CursorData>
    cursors.push({
      clientId: Number(clientId),
      name: typeof data.name === "string" && data.name.trim() ? data.name : "Someone",
      color: typeof data.color === "string" && /^#[0-9a-f]{3,8}$/i.test(data.color) ? data.color : FALLBACK_COLOR,
      range,
    })
  }
  return cursors.sort((a, b) => a.clientId - b.clientId)
}

function relative(rect: DOMRect, origin: DOMRect): CursorRect {
  return { top: rect.top - origin.top, left: rect.left - origin.left, width: rect.width, height: rect.height }
}

/**
 * Place each cursor in coordinates relative to `origin` (the overlay's box).
 * `toDOMRange` is the editor's Slate → DOM mapping; nodes that are not
 * rendered (virtualized or lazy blocks) simply produce no box.
 */
export function cursorBoxes(cursors: RemoteCursor[], toDOMRange: (range: BaseRange) => Range | undefined, origin: DOMRect): RemoteCursorBox[] {
  const boxes: RemoteCursorBox[] = []
  for (const cursor of cursors) {
    let domRange: Range | undefined
    let caretRange: Range | undefined
    try {
      domRange = toDOMRange(cursor.range)
      caretRange = toDOMRange({ anchor: cursor.range.focus, focus: cursor.range.focus })
    } catch {
      continue
    }
    if (!domRange || !caretRange) continue
    const caretRects = [...caretRange.getClientRects()]
    const caretRect = caretRects[caretRects.length - 1] ?? caretRange.getBoundingClientRect()
    if (!caretRect || (caretRect.height === 0 && caretRect.top === 0 && caretRect.left === 0)) continue
    const selection = domRange.collapsed
      ? []
      : [...domRange.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0).map((rect) => relative(rect, origin))
    const caret = relative(caretRect, origin)
    boxes.push({ clientId: cursor.clientId, name: cursor.name, color: cursor.color, caret: { ...caret, width: 2 }, selection })
  }
  return boxes
}
