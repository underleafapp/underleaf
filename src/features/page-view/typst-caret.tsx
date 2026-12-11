import { useEffect, useMemo, useRef, useState, type RefObject } from "react"
import { RangeApi } from "platejs"
import { useEditorSelector, type PlateEditor } from "platejs/react"
import { CaretMap, type CaretPoint, type PageCarets } from "@/features/typst/typst-carets"
import { elementText, idsBetween, toCaretPoint, toSlatePoint, wordAt, type SlatePoint } from "./typst-caret-points"
import type { SheetGeometry } from "./sheet-css"

/**
 * When Typst draws the pages, the browser draws no text at all: the editing
 * layer is transparent, and the caret and selection are drawn here at the
 * places Typst set the characters, from the same layout as the drawing on
 * screen. Clicks, drags and the keys that move by line (up, down, Home, End)
 * go through Typst's lines too, since the invisible layer's own lines are not
 * the ones on the page.
 *
 * The title block's fields (`data-edit-key`, outside the Slate editor) get the
 * same treatment: Typst names their text by the field's key.
 *
 * Text Typst does not report (an equation, a figure, a block the engine has no
 * lines for) keeps the browser's own handling.
 */

/** A field of the title block or cover by its key (`data-edit-key`, as Typst names its text). */
function fieldOf(sheet: HTMLElement, id: string): HTMLElement | null {
  return sheet.querySelector<HTMLElement>(`[data-edit-key="${CSS.escape(id)}"]`)
}

/** The offset of a DOM point in a field's text. */
function fieldOffset(field: HTMLElement, node: Node, offset: number): number {
  const range = document.createRange()
  range.selectNodeContents(field)
  range.setEnd(node, offset)
  return range.toString().length
}

/** The DOM point for an offset in a field's text. */
function fieldPoint(field: HTMLElement, offset: number): [Node, number] {
  const walker = document.createTreeWalker(field, NodeFilter.SHOW_TEXT)
  let left = offset
  let last: Text | undefined
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (left <= node.data.length) return [node, left]
    left -= node.data.length
    last = node
  }
  return last ? [last, last.data.length] : [field, 0]
}

interface FieldSelection {
  id: string
  anchor: number
  focus: number
}

const PT = 96 / 72
const IS_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)

type Children = Parameters<typeof toCaretPoint>[0]

/** How long the caret may wait for an edit's drawing before it is placed on the old one. */
const HOLD_MS = 250

interface Props {
  editor: PlateEditor
  sheetRef: RefObject<HTMLElement | null>
  geometry: SheetGeometry
  zoom: number
  carets: ReadonlyArray<PageCarets | undefined>
  enabled: boolean
}

export function TypstCaretLayer({ editor, sheetRef, geometry, zoom, carets, enabled }: Props) {
  const map = useMemo(() => new CaretMap(carets), [carets])
  const selection = useEditorSelector((current) => current.selection, [])
  const [focused, setFocused] = useState(false)
  // The title block field being edited, and its selection as offsets into its text.
  const [field, setField] = useState<FieldSelection | undefined>(undefined)
  const fieldRef = useRef(field)
  fieldRef.current = field
  // After End, a caret at a line break sits at the end of the line it was on, not the start of the next.
  const before = useRef(false)
  // The column kept across a run of up and down moves.
  const goal = useRef<{ x: number; at: CaretPoint } | undefined>(undefined)
  const caretRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef(map)
  mapRef.current = map
  // The text the drawings on screen were laid out from (near enough: the text when they arrived).
  // While an edit waits for its drawing, the caret stays where it was rather than jumping to where
  // the edited offset falls in the old drawing.
  const drawnFor = useRef({ map, children: editor.children })
  if (drawnFor.current.map !== map) drawnFor.current = { map, children: editor.children }
  // An edit whose drawing never changes (nothing on the page moved) must not hold the caret for long.
  const holdSince = useRef<{ children: unknown; at: number } | undefined>(undefined)
  const [tick, setTick] = useState(0)
  const lastShown = useRef<{ caret: ReturnType<CaretMap["rect"]>; boxes: ReturnType<CaretMap["selection"]> } | undefined>(undefined)

  const children = () => editor.children as unknown as Children
  const isVoid = (path: number[]) => {
    const entry = editor.api.node(path)
    return entry ? editor.api.isVoid(entry[0] as never) : false
  }
  const caretOf = (point: SlatePoint | undefined) => (point ? toCaretPoint(children(), mapRef.current, point) : undefined)
  const slateOf = (point: CaretPoint) => toSlatePoint(children(), point, isVoid)

  useEffect(() => {
    const sheet = sheetRef.current
    const root = sheet?.querySelector<HTMLElement>("[data-slate-editor]")
    if (!enabled || !sheet || !root) return
    const sync = () => setFocused(root.contains(document.activeElement))
    sync()
    root.addEventListener("focusin", sync)
    root.addEventListener("focusout", sync)
    const syncField = () => {
      const active = document.activeElement
      const selection = document.getSelection()
      if (!(active instanceof HTMLElement) || !active.dataset.editKey || !sheet.contains(active) || !selection?.anchorNode || !selection.focusNode) {
        setField(undefined)
        return
      }
      const next = { id: active.dataset.editKey, anchor: fieldOffset(active, selection.anchorNode, selection.anchorOffset), focus: fieldOffset(active, selection.focusNode, selection.focusOffset) }
      setField((current) => (current && current.id === next.id && current.anchor === next.anchor && current.focus === next.focus ? current : next))
    }
    document.addEventListener("selectionchange", syncField)
    sheet.addEventListener("focusout", syncField)

    const pagePoint = (event: MouseEvent) => {
      const rect = sheet.getBoundingClientRect()
      const x = (event.clientX - rect.left) / zoom
      const y = (event.clientY - rect.top) / zoom
      const page = Math.floor(y / geometry.periodPx) + 1
      return { page, x: x / PT, y: (y - (page - 1) * geometry.periodPx) / PT }
    }
    const select = (anchor: CaretPoint, focus: CaretPoint) => {
      const a = slateOf(anchor)
      const f = slateOf(focus)
      if (!a || !f) return false
      before.current = false
      goal.current = undefined
      editor.tf.select({ anchor: a, focus: f })
      return true
    }

    let dragAnchor: CaretPoint | undefined
    const onMove = (event: MouseEvent) => {
      if (!dragAnchor) return
      const at = pagePoint(event)
      const hit = mapRef.current.hit(at.page, at.x, at.y)
      if (hit) select(dragAnchor, hit)
    }
    const onUp = () => {
      dragAnchor = undefined
      window.removeEventListener("mousemove", onMove)
      window.removeEventListener("mouseup", onUp)
    }
    const selectField = (element: HTMLElement, anchor: number, focus: number) => {
      element.focus({ preventScroll: true })
      const selection = document.getSelection()
      if (!selection) return
      const [anchorNode, anchorOffset] = fieldPoint(element, anchor)
      const [focusNode, focusOffset] = fieldPoint(element, focus)
      selection.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset)
    }
    let dragField: { element: HTMLElement; id: string; anchor: number } | undefined
    const onFieldMove = (event: MouseEvent) => {
      if (!dragField) return
      const at = pagePoint(event)
      const hit = mapRef.current.hit(at.page, at.x, at.y)
      if (hit?.id === dragField.id) selectField(dragField.element, dragField.anchor, hit.offset)
    }
    const onFieldUp = () => {
      dragField = undefined
      window.removeEventListener("mousemove", onFieldMove)
      window.removeEventListener("mouseup", onFieldUp)
    }
    const onDown = (event: MouseEvent) => {
      if (event.button !== 0 || !(event.target instanceof Element)) return
      const inEditor = root.contains(event.target)
      const inGhost = !!event.target.closest("[data-typst-ghost]")
      if (!inEditor && !inGhost) return
      // Controls drawn on the page and blocks that are not text keep their own clicks.
      if (event.target.closest('[data-underleaf-ui], [data-edit-control], [data-edit-remove], [contenteditable="false"]:not([data-typst-ghost] *), input, textarea, button, select')) return
      const at = pagePoint(event)
      const hit = mapRef.current.hit(at.page, at.x, at.y)
      // Far from any line Typst set (beside a figure, in an equation): the browser's own click.
      if (!hit || hit.dy > 18) return
      const element = fieldOf(sheet, hit.id)
      if (element) {
        event.preventDefault()
        const text = element.textContent ?? ""
        let [anchor, focus] = [hit.offset, hit.offset]
        if (event.detail === 2) [anchor, focus] = wordAt(text, hit.offset)
        else if (event.detail >= 3) [anchor, focus] = [0, text.length]
        else if (event.shiftKey && fieldRef.current?.id === hit.id) anchor = fieldRef.current.anchor
        selectField(element, anchor, focus)
        if (event.detail <= 1) {
          dragField = { element, id: hit.id, anchor }
          window.addEventListener("mousemove", onFieldMove)
          window.addEventListener("mouseup", onFieldUp)
        }
        return
      }
      if (!inEditor) return
      event.preventDefault()
      const current = editor.selection
      let anchor: CaretPoint = hit
      let focus: CaretPoint = hit
      if (event.detail === 2 || event.detail === 3) {
        const text = elementText(children(), hit.id)
        const [start, end] = event.detail === 2 ? wordAt(text, hit.offset) : [0, text.length]
        anchor = { id: hit.id, offset: start }
        focus = { id: hit.id, offset: end }
      } else if (event.shiftKey && current) {
        anchor = caretOf(current.anchor) ?? hit
      }
      if (!select(anchor, focus)) return
      root.focus({ preventScroll: true })
      if (event.detail <= 1) {
        dragAnchor = anchor
        window.addEventListener("mousemove", onMove)
        window.addEventListener("mouseup", onUp)
      }
    }

    const onKey = (event: KeyboardEvent) => {
      const current = editor.selection
      if (!current || event.altKey || event.isComposing) return
      const lineKey = IS_MAC ? event.metaKey && !event.ctrlKey && (event.key === "ArrowLeft" || event.key === "ArrowRight") : false
      const vertical = (event.key === "ArrowUp" || event.key === "ArrowDown") && !event.metaKey && !event.ctrlKey
      const homeEnd = (event.key === "Home" || event.key === "End") && !event.metaKey && !event.ctrlKey
      if (!vertical && !homeEnd && !lineKey) {
        if (event.key.startsWith("Arrow") || event.key.length === 1) before.current = false
        return
      }
      const focus = caretOf(current.focus)
      if (!focus) return
      const map = mapRef.current
      let next: CaretPoint | undefined
      if (vertical) {
        const rect = map.rect(focus, before.current)
        if (!rect) return
        const x = goal.current && goal.current.at.id === focus.id && goal.current.at.offset === focus.offset ? goal.current.x : rect.x
        next = map.vertical(focus, event.key === "ArrowUp" ? -1 : 1, x, before.current)
        if (!next) return
        event.preventDefault()
        const anchor = event.shiftKey ? caretOf(current.anchor) : next
        if (!anchor || !select(anchor, next)) return
        goal.current = { x, at: next }
      } else {
        const toEnd = event.key === "End" || event.key === "ArrowRight"
        next = map.lineBoundary(focus, toEnd ? "end" : "start", before.current)
        if (!next) return
        event.preventDefault()
        const anchor = event.shiftKey ? caretOf(current.anchor) : next
        if (!anchor || !select(anchor, next)) return
        before.current = toEnd
      }
    }

    sheet.addEventListener("mousedown", onDown, true)
    root.addEventListener("keydown", onKey, true)
    return () => {
      onUp()
      onFieldUp()
      document.removeEventListener("selectionchange", syncField)
      sheet.removeEventListener("focusout", syncField)
      root.removeEventListener("focusin", sync)
      root.removeEventListener("focusout", sync)
      sheet.removeEventListener("mousedown", onDown, true)
      root.removeEventListener("keydown", onKey, true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, enabled, geometry.periodPx, sheetRef, zoom])

  const shown = useMemo(() => {
    if (enabled && field && map.has(field.id)) {
      const caret = map.rect({ id: field.id, offset: field.focus })
      if (field.anchor === field.focus) return { caret, boxes: [] }
      const [start, end] = field.anchor < field.focus ? [field.anchor, field.focus] : [field.focus, field.anchor]
      return { caret, boxes: map.selection([field.id], { id: field.id, offset: start }, { id: field.id, offset: end }) }
    }
    if (!enabled || !selection) return undefined
    if (editor.children !== drawnFor.current.children && lastShown.current) {
      if (holdSince.current?.children !== drawnFor.current.children) holdSince.current = { children: drawnFor.current.children, at: performance.now() }
      if (performance.now() - holdSince.current.at < HOLD_MS) return lastShown.current
    }
    const anchor = toCaretPoint(editor.children as unknown as Children, map, selection.anchor)
    const focus = toCaretPoint(editor.children as unknown as Children, map, selection.focus)
    if (!focus) return undefined
    const collapsed = selection.anchor.path.join() === selection.focus.path.join() && selection.anchor.offset === selection.focus.offset
    const caret = map.rect(focus, before.current)
    if (collapsed || !anchor) return { caret, boxes: [] }
    const forward = !RangeApi.isBackward(selection)
    const [start, end] = forward ? [selection.anchor, selection.focus] : [selection.focus, selection.anchor]
    const [startCaret, endCaret] = forward ? [anchor, focus] : [focus, anchor]
    const ids = idsBetween(editor.children as unknown as Children, map, start.path, end.path)
    return { caret, boxes: map.selection(ids, startCaret, endCaret) }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `tick` ends a hold
  }, [editor, enabled, field, map, selection, tick])

  const holding = shown !== undefined && shown === lastShown.current && editor.children !== drawnFor.current.children
  lastShown.current = shown
  useEffect(() => {
    if (!holding) return
    const timer = window.setTimeout(() => setTick((tick) => tick + 1), HOLD_MS)
    return () => window.clearTimeout(timer)
  }, [holding])
  const visible = focused || !!field
  // Keep the caret on screen as it moves (the browser's own scrolling is off: it follows the invisible layer).
  useEffect(() => {
    if (!visible || !shown?.caret) return
    caretRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" })
  }, [visible, shown])

  // The page view tells the paint CSS to hide the browser's caret only while this one stands in for it.
  useEffect(() => {
    const sheet = sheetRef.current
    if (!sheet) return
    // "field" while a title block field shows Typst's caret: the browser's caret leaves that field too.
    const fieldCaret = enabled && !!field && map.has(field.id)
    if (enabled && shown) sheet.setAttribute("data-typst-caret", fieldCaret ? "field" : "")
    else sheet.removeAttribute("data-typst-caret")
  }, [enabled, field, map, sheetRef, shown])

  if (!shown || !visible) return null
  const top = (page: number, y: number) => (page - 1) * geometry.periodPx + y * PT
  const { caret } = shown
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-[1]">
      {shown.boxes.map((box, index) => (
        <div
          key={index}
          className="absolute bg-brand/25"
          style={{ left: box.left * PT, top: top(box.page, box.top), width: (box.right - box.left) * PT, height: (box.bottom - box.top) * PT }}
        />
      ))}
      {caret && shown.boxes.length === 0 && (
        <div
          ref={caretRef}
          // A new key restarts the blink, so the caret shows solid right after it moves.
          key={`${caret.page}:${caret.x}:${caret.top}`}
          className="ul-typst-caret absolute"
          style={{ left: caret.x * PT - 0.75, top: top(caret.page, caret.top), width: 1.5, height: (caret.bottom - caret.top) * PT }}
        />
      )}
    </div>
  )
}
