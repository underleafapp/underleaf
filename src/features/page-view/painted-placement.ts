import { useEffect, type RefObject } from "react"
import type { PlateEditor } from "platejs/react"
import { engineLayoutStore } from "@/features/typst/typst-layout"
import type { EngineBlock } from "@/features/typst/protocol"
import { innerElement } from "./block-geometry"
import type { SheetGeometry } from "./sheet-css"

/**
 * Where Typst draws the pages, the editing layer is placed over its drawing:
 * every top-level block is moved (with the CSS `translate` property, which
 * leaves the flow alone) so its first line sits on the line Typst drew. The
 * DOM paginator (`usePageLayout`) opens no space then; Typst decided the pages.
 *
 * A block that changed since Typst laid it out keeps the offset it had, so the
 * paragraph being typed in stays where its drawing is until the next answer.
 */

const PT = 96 / 72

interface Offset { x: number; y: number }
const ZERO: Offset = { x: 0, y: 0 }

/** Points inside an element's own box, at zoom 1: its inner element's top, and its first glyph (null when it has none, absent until asked for). */
interface Anchor { box: Offset; glyph?: Offset | null }

/** The first character's box: its vertical centre (Typst reports a line's top and bottom as ascender and descender) and its left edge. */
function firstGlyph(inner: HTMLElement): { center: number; left: number; node: Node } | undefined {
  const walker = document.createTreeWalker(inner, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => (node.textContent && node.textContent.trim() && !(node.parentElement?.closest("[data-underleaf-ui], [contenteditable=false]")) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP),
  })
  const text = walker.nextNode()
  if (!text || !text.textContent) return undefined
  const start = text.textContent.search(/\S/)
  const range = document.createRange()
  range.setStart(text, start)
  range.setEnd(text, start + 1)
  const rect = range.getBoundingClientRect()
  if (rect.height === 0) return undefined
  return { center: (rect.top + rect.bottom) / 2, left: rect.left, node: text }
}

function target(block: EngineBlock, geometry: SheetGeometry): { x?: number; y: number; centered: boolean } {
  const line = block.lines[0]
  if (line) return { x: line.left === undefined ? undefined : line.left * PT, y: (line.page - 1) * geometry.periodPx + ((line.top + line.bottom) / 2) * PT, centered: true }
  return { y: (block.page - 1) * geometry.periodPx + block.top * PT, centered: false }
}

export function usePaintedPlacement({ editor, sheetRef, geometry, zoom, enabled }: { editor: PlateEditor; sheetRef: RefObject<HTMLElement | null>; geometry: SheetGeometry; zoom: number; enabled: boolean }): void {
  useEffect(() => {
    const sheet = sheetRef.current
    if (!enabled || !sheet) return
    const offsets = new WeakMap<HTMLElement, Offset>()
    const moved = new Set<HTMLElement>()
    let frame = 0
    let disposed = false

    // Where each element's first glyph (or its inner box) sits inside its own box, without the
    // offsets of elements between them. It changes only when the element's content does, so a
    // keystroke measures one block instead of walking every block's text.
    const anchors = new WeakMap<HTMLElement, Anchor>()
    const nestedOf = new WeakMap<HTMLElement, HTMLElement[]>()
    const innerOf = new WeakMap<HTMLElement, HTMLElement>()
    const idOf = new WeakMap<HTMLElement, string | undefined>()
    const staleOf = new WeakMap<HTMLElement, boolean>()
    // Where each placed element's box sits, relative to the sheet and without this view's offsets,
    // and each block's height. Valid while nothing above it changed size, so a keystroke that keeps
    // the paragraph's height reads no other block's position.
    const naturals = new WeakMap<HTMLElement, Offset>()
    const heights = new WeakMap<HTMLElement, number>()
    let clean = new WeakSet<HTMLElement>()
    let measureAll = true
    const remeasure = () => {
      clean = new WeakSet()
      measureAll = true
      schedule()
    }

    /** The sum of this view's offsets on the elements from `node` up to, not including, `top`. */
    const between = (node: Node | null, top: HTMLElement): Offset => {
      let x = 0
      let y = 0
      for (let up = node instanceof HTMLElement ? node : node?.parentElement ?? null; up && up !== top; up = up.parentElement) {
        const offset = offsets.get(up)
        if (offset) { x += offset.x; y += offset.y }
      }
      return { x, y }
    }

    const anchorOf = (element: HTMLElement, inner: HTMLElement, centered: boolean): Anchor => {
      let anchor = anchors.get(element)
      if (!anchor) {
        const box = element.getBoundingClientRect()
        const innerBox = inner === element ? box : inner.getBoundingClientRect()
        const lift = between(inner, element)
        anchor = { box: { x: 0, y: (innerBox.top - box.top) / zoom - lift.y } }
        anchors.set(element, anchor)
      }
      if (centered && anchor.glyph === undefined) {
        const box = element.getBoundingClientRect()
        const glyph = firstGlyph(inner)
        if (glyph) {
          const lift = between(glyph.node, element)
          anchor.glyph = { x: (glyph.left - box.left) / zoom - lift.x, y: (glyph.center - box.top) / zoom - lift.y }
        } else anchor.glyph = null
      }
      return anchor
    }

    // How an element is moved. Positioned elements and transforms are paint layers, which every hit
    // test, paint and commit walks, so a top-level block (`.ul-block`, a flow root here) moves down
    // with its top margin, which carries every block after it along: its margin is the difference
    // from the block before. Only a sideways move needs `left`. Other elements in the flow move with
    // top and left; anything positioned (a footnote taken out of the flow) keeps a translate.
    const kinds = new WeakMap<HTMLElement, "margin" | "relative" | "transform">()
    const kindOf = (element: HTMLElement) => {
      let kind = kinds.get(element)
      if (!kind) {
        const position = getComputedStyle(element).position
        const inFlow = position === "static" || position === "relative"
        kind = !inFlow ? "transform" : element.classList.contains("ul-block") && element.parentElement?.hasAttribute("data-slate-editor") ? "margin" : "relative"
        kinds.set(element, kind)
      }
      return kind
    }
    const written = new WeakMap<HTMLElement, string>()
    const move = (element: HTMLElement, offset: Offset, flowY = 0) => {
      const kind = kindOf(element)
      const x = offset.x
      const y = offset.y - flowY
      const key = `${kind} ${x} ${y}`
      if (written.get(element) === key) return
      written.set(element, key)
      if (kind === "transform") {
        element.style.translate = x === 0 && y === 0 ? "" : `${x}px ${y}px`
        return
      }
      if (kind === "margin") element.style.marginTop = y === 0 ? "" : `${y}px`
      else element.style.top = y === 0 ? "" : `${y}px`
      element.style.left = x === 0 ? "" : `${x}px`
      element.style.position = x === 0 && (kind === "margin" || y === 0) ? "" : "relative"
    }
    /** Moves the top-level blocks in order: a margin moves everything after it, so each takes only what is left. */
    const moveTopLevel = (root: HTMLElement) => {
      let flowY = 0
      for (let child = root.firstElementChild; child; child = child.nextElementSibling) {
        if (!(child instanceof HTMLElement)) continue
        const carried = flowY
        let offset = offsets.get(child)
        // A block not placed yet is where the margins before it carry it.
        if (!offset) {
          offset = { x: 0, y: carried }
          offsets.set(child, offset)
        }
        move(child, offset, carried)
        if (kindOf(child) === "margin") flowY = offset.y
      }
    }

    let nodesFor: unknown
    let nodes = new Map<string, unknown>()

    const pass = () => {
      frame = 0
      if (disposed) return
      const root = sheet.querySelector<HTMLElement>("[data-slate-editor]")
      if (!root) return
      const layout = engineLayoutStore(editor).getState()
      if (nodesFor !== editor.children) {
        nodesFor = editor.children
        nodes = new Map()
        for (const node of editor.children) if (typeof node.id === "string") nodes.set(node.id, node)
      }
      let sheetRect: DOMRect | undefined
      const sheetBox = () => (sheetRect ??= sheet.getBoundingClientRect())
      // Set once a block changed size: every block after it moved, so it is read again.
      let flowMoved = measureAll
      measureAll = false
      // Blocks came or went: bring every block's margin back in line with its offset before reading.
      if (flowMoved) moveTopLevel(root)

      // Reads first, for every block, then the writes: no layout is forced between them.
      const writes: Array<[HTMLElement, Offset]> = []
      const stale: Array<[HTMLElement, boolean]> = []
      const naturalOf = (element: HTMLElement, parent: { current: Offset }): Offset => {
        // Something taken out of the flow (a footnote) sits where the margins around it leave it: read it every time.
        let natural = flowMoved || kindOf(element) === "transform" ? undefined : naturals.get(element)
        if (!natural) {
          const current = offsets.get(element) ?? ZERO
          const box = element.getBoundingClientRect()
          natural = { x: (box.left - sheetBox().left) / zoom - current.x - parent.current.x, y: (box.top - sheetBox().top) / zoom - current.y - parent.current.y }
          naturals.set(element, natural)
        }
        return natural
      }
      const place = (element: HTMLElement, inner: HTMLElement, block: EngineBlock, parent: { current: Offset; next: Offset }) => {
        const current = offsets.get(element) ?? ZERO
        const goal = target(block, geometry)
        const anchor = anchorOf(element, inner, goal.centered)
        const glyph = goal.centered ? anchor.glyph ?? undefined : undefined
        const natural = naturalOf(element, parent)
        // Where the element's first glyph (or inner box) would be with none of this view's offsets.
        const naturalY = natural.y + (glyph ?? anchor.box).y
        const naturalX = glyph ? natural.x + glyph.x : undefined
        const offset = {
          x: goal.x !== undefined && naturalX !== undefined ? Math.round((goal.x - naturalX - parent.next.x) * 4) / 4 : 0,
          y: Math.round((goal.y - naturalY - parent.next.y) * 4) / 4,
        }
        if (Math.abs(offset.x - current.x) >= 0.25 || Math.abs(offset.y - current.y) >= 0.25) writes.push([element, offset])
        return { current: { x: parent.current.x + current.x, y: parent.current.y + current.y }, next: { x: parent.next.x + offset.x, y: parent.next.y + offset.y } }
      }
      for (let child = root.firstElementChild; child; child = child.nextElementSibling) {
        if (!(child instanceof HTMLElement) || child.hasAttribute("data-slate-placeholder")) continue
        const outer = child
        if (!clean.has(outer)) {
          // Its content changed (or it is new): measure it again, and everything after it if its size changed.
          const height = outer.getBoundingClientRect().height
          if (heights.get(outer) !== height) flowMoved = true
          heights.set(outer, height)
          anchors.delete(outer)
          naturals.delete(outer)
          for (const element of nestedOf.get(outer) ?? []) { anchors.delete(element); naturals.delete(element) }
          const inner = innerElement(outer)
          innerOf.set(outer, inner)
          idOf.set(outer, inner.dataset.blockId ?? outer.dataset.blockId)
          nestedOf.set(outer, Array.from(outer.querySelectorAll<HTMLElement>("[data-block-id]")).filter((element) => element !== inner && element !== outer))
          clean.add(outer)
        }
        const inner = innerOf.get(outer)!
        const id = idOf.get(outer)
        // A block Typst has not laid out as it is now waits for its drawing.
        const isFresh = id !== undefined && layout.map !== undefined && layout.nodes.get(id) === nodes.get(id)
        if ((staleOf.get(outer) ?? outer.hasAttribute("data-stale")) === isFresh) stale.push([outer, !isFresh])
        if (!isFresh || id === undefined) continue
        const block = layout.byId.get(id)
        const base = block ? place(outer, inner, block, { current: ZERO, next: ZERO }) : { current: offsets.get(outer) ?? ZERO, next: offsets.get(outer) ?? ZERO }
        // Text elements inside it (cells, callout paragraphs, column text) that Typst reports lines for.
        const nested = nestedOf.get(outer)!
        if (nested.length === 0) continue
        const frames = new Map<HTMLElement, { current: Offset; next: Offset }>()
        for (const element of nested) {
          const nestedBlock = element.dataset.blockId ? layout.byId.get(element.dataset.blockId) : undefined
          if (!nestedBlock?.lines.length) continue
          let parent = base
          for (let up = element.parentElement; up && up !== outer; up = up.parentElement) {
            const known = frames.get(up)
            if (known) { parent = known; break }
          }
          frames.set(element, place(element, element, nestedBlock, parent))
        }
      }
      // Anything changed before these writes is read now, so the records of the writes can be told apart.
      if (changes(mutations.takeRecords())) schedule()
      for (const [outer, value] of stale) {
        staleOf.set(outer, value)
        outer.toggleAttribute("data-stale", value)
      }
      let topLevel = false
      for (const [element, offset] of writes) {
        offsets.set(element, offset)
        moved.add(element)
        if (element.parentElement === root) topLevel = true
        else move(element, offset)
      }
      if (topLevel) {
        moveTopLevel(root)
        // Moving blocks moves what is out of the flow beside them: place that again once they settle.
        if (writes.some(([element]) => kindOf(element) !== "transform")) for (let child = root.firstElementChild; child; child = child.nextElementSibling) {
          if (child instanceof HTMLElement && kindOf(child) === "transform" && offsets.has(child)) { schedule(); break }
        }
      }
      changes(mutations.takeRecords(), new Set(writes.map(([element]) => element)))
      for (const element of moved) if (!element.isConnected) moved.delete(element)
    }
    const schedule = () => {
      if (!frame && !disposed) frame = requestAnimationFrame(pass)
    }

    const stop = engineLayoutStore(editor).subscribe(schedule)
    const changes = (records: MutationRecord[], own?: ReadonlySet<Node>): boolean => {
      const root = sheet.querySelector("[data-slate-editor]")
      let changed = false
      for (const record of records) {
        // This view's own writes change nothing it measures.
        if (record.type === "attributes" && (record.attributeName === "data-stale" || (record.attributeName === "style" && own?.has(record.target)))) continue
        changed = true
        // Blocks added or removed move every block after them.
        if (record.target === root) { measureAll = true; continue }
        // Otherwise the top-level block the change is in.
        let node: Node | null = record.target
        while (node && node.parentNode !== root) node = node.parentNode
        if (node instanceof HTMLElement) clean.delete(node)
      }
      return changed
    }
    const mutations = new MutationObserver((records) => {
      if (changes(records)) schedule()
    })
    const root = sheet.querySelector("[data-slate-editor]")
    if (root) mutations.observe(root, { childList: true, subtree: true, characterData: true, attributes: true })
    const resizes = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(remeasure)
    resizes?.observe(sheet)
    schedule()
    void document.fonts?.ready.then(remeasure)

    return () => {
      disposed = true
      stop()
      mutations.disconnect()
      resizes?.disconnect()
      if (frame) cancelAnimationFrame(frame)
      for (const element of moved) {
        for (const property of ["translate", "margin-top", "top", "left", "position"]) element.style.removeProperty(property)
      }
      for (const outer of Array.from(sheet.querySelector("[data-slate-editor]")?.children ?? [])) {
        if (outer instanceof HTMLElement) outer.removeAttribute("data-stale")
      }
    }
  }, [editor, sheetRef, geometry, zoom, enabled])
}
