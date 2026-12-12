import { useEffect } from "react"
import type { Value } from "platejs"
import type { PlateEditor } from "platejs/react"
import { useEditorSelector } from "platejs/react"
import { createStore, type StoreApi } from "zustand/vanilla"
import type { PublishingSettings } from "@underleaf/document-core/schema"
import type { EngineBlock, EngineLine, PageMap } from "./protocol"
import { typstEngine } from "./typst-engine"

/**
 * The engine's layout of the editor's document: where Typst put every block
 * and line. A block's entry holds only while the block is the same node that
 * was laid out; the page view and the line breaks drop it the moment the
 * block is edited, and pick up the next answer (tens of milliseconds later).
 */
export interface EngineLayout {
  map: PageMap | undefined
  /** The top-level nodes the map was made from, by id. */
  nodes: ReadonlyMap<string, unknown>
  /** Order of the top-level ids that were laid out. */
  order: readonly string[]
  /** Milliseconds the last layout took in the worker. */
  ms: number
  byId: ReadonlyMap<string, EngineBlock>
}

const EMPTY: EngineLayout = { map: undefined, nodes: new Map(), order: [], ms: 0, byId: new Map() }

const stores = new WeakMap<object, StoreApi<EngineLayout>>()

export function engineLayoutStore(editor: object): StoreApi<EngineLayout> {
  let store = stores.get(editor)
  if (!store) {
    store = createStore<EngineLayout>(() => EMPTY)
    stores.set(editor, store)
  }
  return store
}

/** The engine's entry for a top-level block, if the block has not changed since it was laid out. */
export function freshBlock(layout: EngineLayout, node: object): EngineBlock | undefined {
  const id = (node as { id?: unknown }).id
  if (!layout.map || typeof id !== "string" || layout.nodes.get(id) !== node) return undefined
  return layout.byId.get(id)
}

function textOf(node: unknown): string {
  if (typeof node !== "object" || node === null) return ""
  const record = node as { text?: unknown; children?: unknown }
  if (typeof record.text === "string") return record.text
  if (!Array.isArray(record.children)) return ""
  let text = ""
  for (const child of record.children) text += textOf(child)
  return text
}

/**
 * Line starts carried over an edit Typst has not laid out yet: lines that
 * start before the edit keep their place, lines after it move with the text,
 * and a line that started inside the edited stretch is dropped. While typing
 * in a line this is exactly what Typst answers, so the block keeps its lines
 * (no rewrap, no jump) and the answer changes nothing on screen.
 */
export function carriedLines(before: string, after: string, lines: readonly EngineLine[]): EngineLine[] {
  let prefix = 0
  const shortest = Math.min(before.length, after.length)
  while (prefix < shortest && before.charCodeAt(prefix) === after.charCodeAt(prefix)) prefix += 1
  let suffix = 0
  while (suffix < shortest - prefix && before.charCodeAt(before.length - 1 - suffix) === after.charCodeAt(after.length - 1 - suffix)) suffix += 1
  const editEnd = before.length - suffix
  const delta = after.length - before.length
  const carried: EngineLine[] = []
  for (const line of lines) {
    const start = line.start <= prefix ? line.start : line.start >= editEnd ? line.start + delta : undefined
    // A line whose start was deleted along with the line above's text merges into it.
    if (start === undefined || (carried.length > 0 && start <= carried[carried.length - 1]!.start)) continue
    carried.push(start === line.start ? line : { ...line, start })
  }
  return carried
}

const carriedCache = new WeakMap<object, { map: PageMap; lines: readonly EngineLine[] }>()

/**
 * The lines a top-level text block shows: the engine's, if the block is the
 * one laid out, else the last laid-out lines carried over the edits since.
 */
export function blockLines(layout: EngineLayout, node: object): readonly EngineLine[] | undefined {
  const fresh = freshBlock(layout, node)
  if (fresh) return fresh.lines
  const id = (node as { id?: unknown }).id
  if (!layout.map || typeof id !== "string") return undefined
  const block = layout.byId.get(id)
  const before = layout.nodes.get(id)
  if (!block || !before || block.lines.length < 2) return undefined
  const cached = carriedCache.get(node)
  if (cached && cached.map === layout.map) return cached.lines
  const lines = carriedLines(textOf(before), textOf(node), block.lines)
  carriedCache.set(node, { map: layout.map, lines })
  return lines
}

function sameLines(a: readonly EngineLine[] | undefined, b: readonly EngineLine[] | undefined): boolean {
  // One line or none draws no breaks.
  const left = a && a.length > 1 ? a : undefined
  const right = b && b.length > 1 ? b : undefined
  if (left === right) return true
  if (!left || !right || left.length !== right.length) return false
  for (let at = 0; at < left.length; at += 1) {
    if (left[at]!.start !== right[at]!.start || left[at]!.hyphen !== right[at]!.hyphen) return false
  }
  return true
}

/**
 * Whether a new layout changes any block's line breaks (or the blocks moved,
 * which changes their paths). Redecorating runs every node's decorate, which
 * on a long document costs more than a frame, so it is skipped when nothing
 * would change.
 */
function linesChanged(children: Value, previous: EngineLayout, next: EngineLayout): boolean {
  for (const node of children) {
    if (!sameLines(blockLines(previous, node), blockLines(next, node))) return true
  }
  return false
}

function sameOrder(a: readonly unknown[], b: readonly unknown[]): boolean {
  if (a.length !== b.length) return false
  for (let at = 0; at < a.length; at += 1) if (a[at] !== b[at]) return false
  return true
}

function topLevel(value: Value): { nodes: Map<string, unknown>; order: string[] } {
  const nodes = new Map<string, unknown>()
  const order: string[] = []
  for (const node of value) {
    if (typeof node.id !== "string") continue
    nodes.set(node.id, node)
    order.push(node.id)
  }
  return { nodes, order }
}

interface Options {
  title: string
  publishing: Partial<PublishingSettings>
  variables: readonly unknown[]
  /** No engine for this editor (tests, or a view that has no pages). */
  disabled?: boolean
}

/**
 * Sends the document to the engine after each edit (never on a caret move:
 * `editor.children` only changes when the content does) and keeps the
 * editor's layout store current.
 */
export function useEngineLayout(editor: PlateEditor, { title, publishing, variables, disabled }: Options): void {
  const children = useEditorSelector((current) => current.children, [])

  useEffect(() => {
    if (disabled || typeof Worker === "undefined") return
    const engine = typstEngine()
    const store = engineLayoutStore(editor)
    const sent = new Map<number, ReturnType<typeof topLevel>>()
    let lastSent = 0
    let lastSnapshot: ReturnType<typeof topLevel> | undefined
    const pending = (seq: number, snapshot: ReturnType<typeof topLevel>) => {
      sent.set(seq, snapshot)
      lastSent = seq
      lastSnapshot = snapshot
    }
    let newest = 0
    let decoratedOrder: readonly unknown[] = []
    const stop = engine.onLayout(({ seq, map, ms }) => {
      // A layout the engine started itself (an image arrived) is of the newest document sent.
      const snapshot = sent.get(seq) ?? (seq > lastSent ? lastSnapshot : undefined)
      if (!snapshot || seq < newest) return
      newest = seq
      for (const key of sent.keys()) if (key <= seq) sent.delete(key)
      const previous = store.getState()
      store.setState({ map, nodes: snapshot.nodes, order: snapshot.order, ms, byId: new Map(map.blocks.map((block) => [block.id, block])) })
      // Decorations hold paths, so blocks added, removed or moved redecorate too.
      const order = editor.children.map((node) => node.id)
      if (!sameOrder(order, decoratedOrder) || linesChanged(editor.children, previous, store.getState())) {
        decoratedOrder = order
        editor.api.redecorate?.()
      }
    })
    sendRef.set(editor, (document) => {
      const seq = engine.layout(document)
      pending(seq, topLevel(document.content))
    })
    return () => {
      stop()
      sendRef.delete(editor)
      store.setState(EMPTY)
    }
  }, [editor, disabled])

  useEffect(() => {
    sendRef.get(editor)?.({ title, content: children, publishing, variables })
  }, [editor, children, title, publishing, variables, disabled])
}

/**
 * `useEngineLayout` in a component of its own: it reads the document on every
 * change, and a host that called it directly (the editor canvas, with its pages)
 * rendered again on every keystroke.
 */
export function EngineLayoutSync({ editor, ...options }: Options & { editor: PlateEditor }): null {
  useEngineLayout(editor, options)
  return null
}

const sendRef = new WeakMap<object, (document: { title: string; content: Value; publishing: Partial<PublishingSettings>; variables: readonly unknown[] }) => void>()
