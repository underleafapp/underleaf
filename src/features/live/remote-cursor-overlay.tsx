import { useEffect, useRef, useState } from "react"
import type { BaseRange } from "slate"
import type { PlateEditor } from "platejs/react"
import { CursorEditor } from "@slate-yjs/core"
import { useDocumentStore } from "@/editor/document/store"
import { cursorBoxes, remoteCursors, type CursorData, type RemoteCursorBox } from "@/features/live/remote-cursors"

/** How long a name label stays up after its cursor last moved. */
const LABEL_MS = 3500

interface PositionedCursor extends RemoteCursorBox {
  showLabel: boolean
}

/**
 * Teammates' carets and selections, drawn over the editor while it is in a
 * live room. Rendered inside the editor's positioned container so the overlay
 * scrolls with the content.
 */
export function RemoteCursorOverlay({ editor }: { editor: PlateEditor }) {
  const live = useDocumentStore((state) => state.liveMode === "live")
  const overlayRef = useRef<HTMLDivElement>(null)
  const [cursors, setCursors] = useState<PositionedCursor[]>([])

  useEffect(() => {
    const overlay = overlayRef.current
    if (!live || !overlay || !CursorEditor.isCursorEditor(editor)) {
      setCursors((current) => (current.length === 0 ? current : []))
      return
    }
    const cursorEditor = editor as unknown as CursorEditor<CursorData>
    const lastMoved = new Map<number, { key: string; at: number }>()
    let frame = 0
    let labelTimer: ReturnType<typeof setTimeout> | undefined
    let shown = "[]"

    const measure = () => {
      frame = 0
      const origin = overlay.getBoundingClientRect()
      const boxes = cursorBoxes(remoteCursors(cursorEditor), (range: BaseRange) => editor.api.toDOMRange(range as never) ?? undefined, origin)
      const now = Date.now()
      const present = new Set<number>()
      const positioned = boxes.map((box) => {
        present.add(box.clientId)
        const key = `${Math.round(box.caret.top)}:${Math.round(box.caret.left)}`
        const previous = lastMoved.get(box.clientId)
        if (!previous || previous.key !== key) lastMoved.set(box.clientId, { key, at: now })
        return { ...box, showLabel: now - lastMoved.get(box.clientId)!.at < LABEL_MS }
      })
      for (const id of [...lastMoved.keys()]) if (!present.has(id)) lastMoved.delete(id)
      // Every keystroke lands here; with nothing new to draw, leave React alone.
      const key = JSON.stringify(positioned)
      if (key !== shown) {
        shown = key
        setCursors(positioned)
      }
      clearTimeout(labelTimer)
      if (positioned.some((cursor) => cursor.showLabel)) labelTimer = setTimeout(schedule, LABEL_MS)
    }
    // Wait a frame so Slate has rendered the change being reacted to.
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure) }

    CursorEditor.on(cursorEditor, "change", schedule)
    const ydoc = cursorEditor.sharedRoot.doc
    ydoc?.on("afterTransaction", schedule)
    const resize = new ResizeObserver(schedule)
    resize.observe(overlay)
    window.addEventListener("resize", schedule)
    schedule()

    return () => {
      CursorEditor.off(cursorEditor, "change", schedule)
      ydoc?.off("afterTransaction", schedule)
      resize.disconnect()
      window.removeEventListener("resize", schedule)
      if (frame) cancelAnimationFrame(frame)
      clearTimeout(labelTimer)
    }
  }, [editor, live])

  return (
    <div ref={overlayRef} aria-hidden className="pointer-events-none absolute inset-0 z-20" data-testid="remote-cursor-overlay">
      {cursors.map((cursor) => (
        <div key={cursor.clientId} data-remote-cursor={cursor.name}>
          {cursor.selection.map((rect, index) => (
            <div
              key={index}
              className="absolute rounded-[2px] opacity-20"
              style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height, backgroundColor: cursor.color }}
            />
          ))}
          <div
            className="absolute transition-[top,left] duration-75 ease-out"
            style={{ top: cursor.caret.top, left: cursor.caret.left, height: cursor.caret.height, width: 2, backgroundColor: cursor.color }}
          >
            <div className="absolute -top-[3px] -left-[2px] size-[6px] rounded-full" style={{ backgroundColor: cursor.color }} />
            <div
              className="absolute bottom-full left-0 mb-[3px] whitespace-nowrap rounded-[3px] rounded-bl-none px-1.5 py-px text-2xs leading-4 font-medium text-white shadow-sm transition-opacity duration-200"
              style={{ backgroundColor: cursor.color, opacity: cursor.showLabel ? 1 : 0 }}
            >
              {cursor.name}
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}
