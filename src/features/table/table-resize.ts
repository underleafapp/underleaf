import * as React from 'react'
import { setTableRowSize } from '@platejs/table'
import { TablePlugin, useOverrideColSize, useOverrideMarginLeft, useOverrideRowSize } from '@platejs/table/react'
import { useEditorPlugin } from 'platejs/react'
import type { TTableElement } from 'platejs'
import { calculateAdjacentColumnResize, calculateMarginResize } from './table-layout'

type Handle = {
  colIndex: number
  rowIndex: number
  direction: 'bottom' | 'left' | 'right'
  handleKey: string
}
type Pointer = React.PointerEvent<HTMLDivElement>
type ResizeController = {
  columnCount: number
  disableMarginLeft: boolean
  clearResizePreview(key: string): void
  setResizePreview(event: Pointer, handle: Handle): void
  startResize(event: Pointer, handle: Handle): void
}
export const TableResizeContext = React.createContext<ResizeController | null>(null)

export function useTableResizeContext() {
  const controller = React.useContext(TableResizeContext)
  if (!controller) throw new Error('TableResizeContext is missing')
  return controller
}

interface Options {
  columnCount: number
  deferColumnResize: boolean
  dragIndicatorRef: React.RefObject<HTMLDivElement | null>
  hoverIndicatorRef: React.RefObject<HTMLDivElement | null>
  marginLeft: number
  tablePath: number[]
  tableRef: React.RefObject<HTMLTableElement | null>
  wrapperRef: React.RefObject<HTMLDivElement | null>
}

function indicator(element: HTMLElement | null, axis?: 'x' | 'y', offset = 0) {
  if (!element) return
  element.style.display = axis ? 'block' : 'none'
  if (axis) element.dataset.axis = axis
  element.style.left = axis === 'x' ? `${offset}px` : ''
  element.style.top = axis === 'y' ? `${offset}px` : ''
}

function handleGeometry(wrapper: HTMLElement, target: HTMLElement, direction: Handle['direction']) {
  const frame = wrapper.getBoundingClientRect()
  const rect = target.getBoundingClientRect()
  const scale = frame.width / wrapper.offsetWidth || 1
  const axis = direction === 'bottom' ? 'y' : 'x'
  const boundary = axis === 'y' ? rect.top + rect.height / 2 - frame.top : rect.left + rect.width / 2 - frame.left
  return { axis, offset: boundary / scale, scale } as const
}

export function trackResize(pointerId: number, move: (event: PointerEvent, commit: boolean) => void, cleanup: () => void) {
  const listeners = new AbortController()
  const { signal } = listeners
  const cancel = () => {
    if (signal.aborted) return
    listeners.abort()
    cleanup()
  }
  window.addEventListener('pointermove', event => {
    if (event.pointerId === pointerId) move(event, false)
  }, { signal })
  window.addEventListener('pointerup', event => {
    if (event.pointerId !== pointerId) return
    try { move(event, true) } finally { cancel() }
  }, { signal })
  window.addEventListener('pointercancel', event => {
    if (event.pointerId === pointerId) cancel()
  }, { signal })
  window.addEventListener('blur', cancel, { signal })
  window.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    cancel()
  }, { capture: true, signal })
  return cancel
}

type Session = { kind: 'hover'; key: string } | { kind: 'drag'; cancel: () => void }

export function useTableResizeController({
  tableRef, wrapperRef, hoverIndicatorRef, dragIndicatorRef, deferColumnResize,
  tablePath, columnCount, marginLeft,
}: Options): ResizeController {
  const { editor, getOptions } = useEditorPlugin(TablePlugin)
  const { disableMarginLeft = false, minColumnWidth = 0 } = getOptions()
  const overrideCol = useOverrideColSize()
  const overrideRow = useOverrideRowSize()
  const overrideMargin = useOverrideMarginLeft()
  const session = React.useRef<Session | null>(null)
  React.useEffect(() => () => {
    if (session.current?.kind === 'drag') session.current.cancel()
  }, [])

  function startResize(event: Pointer, { colIndex, rowIndex, direction }: Handle) {
    const table = tableRef.current
    const wrapper = wrapperRef.current
    const node = editor.api.node(tablePath)?.[0] as TTableElement | undefined
    if (!table || !wrapper || !node || event.button !== 0 || session.current?.kind === 'drag') return
    event.preventDefault()
    event.stopPropagation()
    const row = table.tBodies[0]?.rows.item(rowIndex)
    const vertical = direction === 'bottom'
    const { axis, offset, scale } = handleGeometry(wrapper, event.currentTarget, direction)
    const start = vertical ? event.clientY : event.clientX
    const height = (row?.getBoundingClientRect().height ?? 0) / scale
    const index = direction === 'left' ? 0 : colIndex
    // Read actual column tracks, including in tables with no unmerged row.
    const widths = vertical ? [] : Array.from(table.querySelectorAll(':scope > colgroup > [data-table-column]'), col => col.getBoundingClientRect().width / scale)
    if (vertical ? !row : !widths[index] || (direction === 'right' && !widths[index + 1])) return
    const frozen = vertical || deferColumnResize ? [] : Array.from(table.tBodies[0]?.rows ?? [], tr => tr.getBoundingClientRect().height / scale)
    const hover = hoverIndicatorRef.current
    const drag = dragIndicatorRef.current
    indicator(hover)
    if (row) row.dataset.tableResizing = 'true'
    frozen.forEach((h, index) => { if (h) overrideRow(index, h) })
    indicator(drag, axis, offset)

    function update(pointer: PointerEvent, commit: boolean) {
      // An outside edit may have replaced or moved the table during the drag.
      if (commit && editor.api.node(tablePath)?.[0] !== node) return
      const distance = (vertical ? pointer.clientY : pointer.clientX) - start
      if (commit && Math.abs(distance) < 1) return
      const delta = distance / scale
      if (vertical) {
        const next = Math.max(0, height + delta)
        if (commit) setTableRowSize(editor, { rowIndex, height: next }, { at: tablePath })
        else {
          indicator(drag, axis, offset + next - height)
          overrideRow(rowIndex, next)
        }
        return
      }
      const initial = widths[index]!
      const colSizes = widths.slice()
      if (direction === 'left') {
        const next = calculateMarginResize({ initialColumnWidth: initial, initialMarginLeft: marginLeft, delta, minColumnWidth })
        colSizes[index] = next.columnWidth
        if (commit) {
          if (next.marginLeft !== marginLeft) editor.tf.setNodes({ colSizes, marginLeft: next.marginLeft }, { at: tablePath })
        } else {
          indicator(drag, axis, offset + (deferColumnResize ? next.marginLeft - marginLeft : 0))
          if (!deferColumnResize) {
            overrideMargin(next.marginLeft)
            colSizes.forEach((width, i) => overrideCol(i, width))
          }
        }
        return
      }
      const { currentWidth, nextWidth } = calculateAdjacentColumnResize({
        currentInitial: initial, nextInitial: widths[index + 1], delta, minColumnWidth,
      })
      colSizes[index] = currentWidth
      if (nextWidth !== undefined) colSizes[index + 1] = nextWidth
      if (commit) {
        if (currentWidth !== initial) editor.tf.setNodes({ colSizes }, { at: tablePath })
      } else {
        indicator(drag, axis, offset + currentWidth - initial)
        if (!deferColumnResize) colSizes.forEach((width, i) => overrideCol(i, width))
      }
    }

    const cancel = trackResize(event.pointerId, update, () => {
      session.current = null
      if (row) delete row.dataset.tableResizing
      indicator(drag)
      if (vertical) overrideRow(rowIndex, null)
      if (direction === 'left') overrideMargin(null)
      if (!deferColumnResize) widths.forEach((_, i) => overrideCol(i, null))
      frozen.forEach((h, i) => { if (h) overrideRow(i, null) })
    })
    session.current = { kind: 'drag', cancel }
  }

  return {
    columnCount, disableMarginLeft, startResize,
    setResizePreview(event, handle) {
      const wrapper = wrapperRef.current
      if (!wrapper || session.current?.kind === 'drag') return
      session.current = { kind: 'hover', key: handle.handleKey }
      const { axis, offset } = handleGeometry(wrapper, event.currentTarget, handle.direction)
      indicator(hoverIndicatorRef.current, axis, offset)
    },
    clearResizePreview(key) {
      if (session.current?.kind !== 'hover' || session.current.key !== key) return
      session.current = null
      indicator(hoverIndicatorRef.current)
    },
  }
}
