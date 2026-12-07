import { useEffect } from "react"
import type { Value } from "platejs"
import type { PlateEditor } from "platejs/react"
import { useEditorSelector } from "platejs/react"
import { createStore, type StoreApi } from "zustand/vanilla"
import type { PublishingSettings } from "@underleaf/document-core/schema"
import type { EngineBlock, PageMap } from "./protocol"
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
    const stop = engine.onLayout(({ seq, map, ms }) => {
      // A layout the engine started itself (an image arrived) is of the newest document sent.
      const snapshot = sent.get(seq) ?? (seq > lastSent ? lastSnapshot : undefined)
      if (!snapshot || seq < newest) return
      newest = seq
      for (const key of sent.keys()) if (key <= seq) sent.delete(key)
      store.setState({ map, nodes: snapshot.nodes, order: snapshot.order, ms, byId: new Map(map.blocks.map((block) => [block.id, block])) })
      editor.api.redecorate?.()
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

const sendRef = new WeakMap<object, (document: { title: string; content: Value; publishing: Partial<PublishingSettings>; variables: readonly unknown[] }) => void>()
