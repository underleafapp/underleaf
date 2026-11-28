import { useEffect, useRef, useState } from "react"
import * as Y from "yjs"
import type { Operation } from "slate"
import type { PlateEditor } from "platejs/react"
import { CursorEditor, YjsEditor } from "@slate-yjs/core"
import { useDocumentStore } from "@/editor/document/store"
import type { CursorData } from "@/features/live/remote-cursors"

/** A changed block's mark stays solid this long, then fades out. */
const VISIBLE_MS = 2500
const FADE_MS = 1500
/** Changes that arrive while no teammate is in the room come from an agent or the CLI. */
const AGENT = { name: "Agent", color: "#7c3aed" }
const SOMEONE = { name: "A teammate", color: "#d97706" }

type ChangeListener = (blockIds: string[]) => void
const listeners = new WeakMap<object, Set<ChangeListener>>()
const wrapped = new WeakSet<object>()

/** Remote edits to a block this person changed this recently are treated as their own. */
const OWN_ECHO_MS = 3000

/** The room renames duplicate ids after a split or paste; that is bookkeeping, not an edit. */
function isIdRepair(operation: Operation): boolean {
  if (operation.type !== "set_node") return false
  const keys = new Set([...Object.keys(operation.properties ?? {}), ...Object.keys(operation.newProperties ?? {})])
  return keys.size > 0 && [...keys].every((key) => key === "id")
}

function topLevelIndex(operation: Operation): number | undefined {
  if (operation.type === "set_selection") return undefined
  if (operation.type === "move_node") return operation.newPath[0]
  if (operation.type === "remove_node" && operation.path.length === 1) return undefined
  return "path" in operation ? operation.path[0] : undefined
}

/**
 * Report the top-level blocks that remote edits touch. slate-yjs applies a
 * teammate's or an agent's change through `applyRemoteEvents`, which calls
 * `editor.apply` for each operation; undo and redo arrive the same way with
 * the undo manager as origin, so those are skipped.
 */
function watchRemoteChanges(editor: PlateEditor): void {
  if (wrapped.has(editor)) return
  wrapped.add(editor)
  const yjsEditor = editor as unknown as YjsEditor
  const applyRemoteEvents = yjsEditor.applyRemoteEvents.bind(yjsEditor)
  const slate = editor as unknown as { apply: (operation: Operation) => void }
  const apply = slate.apply.bind(slate)
  let remote = false
  let pending: Set<string> | null = null
  /** When this person last edited each block; the room's echo of those edits is not someone else's change. */
  const touchedLocally = new Map<string, number>()
  yjsEditor.applyRemoteEvents = (events, origin) => {
    remote = !(origin instanceof Y.UndoManager)
    try { applyRemoteEvents(events, origin) } finally { remote = false }
  }
  slate.apply = (operation: Operation) => {
    apply(operation)
    const index = topLevelIndex(operation)
    const id = index === undefined ? undefined : (editor.children[index] as { id?: unknown } | undefined)?.id
    if (typeof id !== "string") return
    if (!remote) {
      if (operation.type !== "set_selection") touchedLocally.set(id, Date.now())
      return
    }
    if (isIdRepair(operation)) return
    const touched = touchedLocally.get(id)
    if (touched !== undefined && Date.now() - touched < OWN_ECHO_MS) return
    if (!pending) {
      pending = new Set()
      queueMicrotask(() => {
        const ids = [...(pending ?? [])]
        pending = null
        for (const listener of listeners.get(editor) ?? []) listener(ids)
      })
    }
    pending.add(id)
  }
}

function remoteAuthor(editor: PlateEditor): { name: string; color: string } {
  if (!CursorEditor.isCursorEditor(editor as never)) return AGENT
  const cursorEditor = editor as unknown as CursorEditor<CursorData>
  const own = cursorEditor.awareness.clientID
  const people = [...cursorEditor.awareness.getStates().entries()]
    .filter(([clientId, state]) => clientId !== own && state && typeof state === "object" && (state as { user?: unknown }).user)
    .map(([, state]) => (state as { user: { name?: unknown; color?: unknown } }).user)
  if (people.length === 0) return AGENT
  if (people.length > 1) return SOMEONE
  const person = people[0]!
  return { name: typeof person.name === "string" ? person.name : SOMEONE.name, color: typeof person.color === "string" ? person.color : SOMEONE.color }
}

interface Mark { id: string; name: string; color: string; at: number; top: number; height: number }

/**
 * A thin bar in the left margin beside every block a teammate or an agent
 * just changed, in their color, fading after a few seconds. Nothing shows
 * while the document is quiet, so the page still reads as a document.
 */
export function RemoteChangeMarks({ editor }: { editor: PlateEditor }) {
  const live = useDocumentStore((state) => state.liveMode === "live")
  const overlayRef = useRef<HTMLDivElement>(null)
  const [marks, setMarks] = useState<Mark[]>([])
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const overlay = overlayRef.current
    if (!live || !overlay || !YjsEditor.isYjsEditor(editor as never)) return
    watchRemoteChanges(editor)
    const active = new Map<string, { name: string; color: string; at: number }>()
    let frame = 0
    let timer: ReturnType<typeof setTimeout> | undefined

    const measure = () => {
      frame = 0
      const origin = overlay.getBoundingClientRect()
      const container = overlay.parentElement
      const current = Date.now()
      const next: Mark[] = []
      for (const [id, mark] of active) {
        if (current - mark.at > VISIBLE_MS + FADE_MS) { active.delete(id); continue }
        const element = container?.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(id)}"]`)
        if (!element) continue
        const box = element.getBoundingClientRect()
        next.push({ id, ...mark, top: box.top - origin.top, height: box.height })
      }
      setMarks(next)
      setNow(current)
      clearTimeout(timer)
      if (active.size) timer = setTimeout(schedule, 250)
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure) }
    const onChange: ChangeListener = (ids) => {
      const author = remoteAuthor(editor)
      const at = Date.now()
      for (const id of ids) active.set(id, { ...author, at })
      schedule()
    }

    const set = listeners.get(editor) ?? new Set()
    set.add(onChange)
    listeners.set(editor, set)
    window.addEventListener("resize", schedule)
    return () => {
      set.delete(onChange)
      window.removeEventListener("resize", schedule)
      if (frame) cancelAnimationFrame(frame)
      clearTimeout(timer)
      setMarks([])
    }
  }, [editor, live])

  return (
    <div ref={overlayRef} aria-hidden className="pointer-events-none absolute inset-0 z-10" data-testid="remote-change-marks">
      {marks.map((mark) => {
        const age = now - mark.at
        const opacity = age < VISIBLE_MS ? 1 : Math.max(0, 1 - (age - VISIBLE_MS) / FADE_MS)
        return (
          <div
            key={mark.id}
            data-remote-change={mark.name}
            title={`Changed by ${mark.name}`}
            className="absolute -left-5 w-[3px] rounded-full transition-opacity duration-300"
            style={{ top: mark.top, height: Math.max(mark.height, 12), background: mark.color, opacity }}
          />
        )
      })}
    </div>
  )
}
