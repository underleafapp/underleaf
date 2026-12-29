import * as React from 'react'
import { getTableColumnCount, setTableRowSize } from '@platejs/table'
import { TablePlugin, useOverrideColSize, useOverrideMarginLeft, useOverrideRowSize, useTableColSizes } from '@platejs/table/react'
import { useEditorPlugin } from 'platejs/react'
import type { TTableElement } from 'platejs'
import {
  calculateAdjacentColumnResize, calculateMarginResize, columnBoundaryOffset,
  resolveTableColumnSizes, roundTableSizeToStep,
} from './table-layout'

type Handle = {
  colIndex: number
  rowIndex: number
  direction: 'bottom' | 'left' | 'right'
  handleKey: string
}
type Pointer = React.PointerEvent<HTMLDivElement>
type ResizeController = {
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
  deferColumnResize: boolean
  dragIndicatorRef: React.RefObject<HTMLDivElement | null>
  hoverIndicatorRef: React.RefObject<HTMLDivElement | null>
  marginLeft: number
  controlColumnWidth: number
  tablePath: number[]
  tableRef: React.RefObject<HTMLTableElement | null>
  wrapperRef: React.RefObject<HTMLDivElement | null>
}

function indicator(element: HTMLElement | null, offset?: number) {
  if (!element) return
  element.style.display = offset === undefined ? 'none' : 'block'
  element.style.left = offset === undefined ? '' : `${offset}px`
}

// Stored sizes are proportions. Keep the rendered pixels local until pointerup.
function renderedWidths(table: HTMLTableElement, fallback: number[]) {
  for (const row of Array.from(table.rows)) {
    const cells = Array.from(row.cells).filter(cell => cell.getAttribute('role') !== 'presentation')
    if (cells.length !== fallback.length || cells.some(cell => cell.colSpan !== 1)) continue
    const widths = cells.map(cell => cell.offsetWidth)
    if (widths.every(width => width > 0)) return widths
  }
  return fallback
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
  return cancel
}

type Session = { kind: 'hover'; key: string } | { kind: 'drag'; cancel: () => void }

export function useTableResizeController({
  tableRef, wrapperRef, hoverIndicatorRef, dragIndicatorRef, deferColumnResize,
  tablePath, controlColumnWidth, marginLeft,
}: Options): ResizeController {
  const { editor, getOptions } = useEditorPlugin(TablePlugin)
  const { disableMarginLeft = false, minColumnWidth = 0 } = getOptions()
  const sizes = useTableColSizes({ disableOverrides: true })
  const overrideCol = useOverrideColSize()
  const overrideRow = useOverrideRowSize()
  const overrideMargin = useOverrideMarginLeft()
  const session = React.useRef<Session | null>(null)
  React.useEffect(() => () => {
    if (session.current?.kind === 'drag') session.current.cancel()
  }, [])

  function startResize(event: Pointer, { colIndex, rowIndex, direction }: Handle) {
    const table = tableRef.current
    const node = editor.api.node(tablePath)?.[0] as TTableElement | undefined
    if (!table || !node || session.current?.kind === 'drag') return
    event.preventDefault()
    event.stopPropagation()
    const row = table.rows.item(rowIndex)
    const vertical = direction === 'bottom'
    const startX = event.clientX
    const startY = event.clientY
    const height = row?.getBoundingClientRect().height ?? 0
    const widths = vertical ? [] : renderedWidths(table, resolveTableColumnSizes(sizes, Math.max(colIndex + 1, getTableColumnCount(node))))
    const frozen = vertical || deferColumnResize ? [] : Array.from(table.rows, tr => tr.getBoundingClientRect().height)
    const hover = hoverIndicatorRef.current
    const drag = dragIndicatorRef.current
    const guide = deferColumnResize ? drag : hover
    indicator(hover)
    if (row) row.dataset.tableResizing = 'true'
    frozen.forEach((h, index) => { if (h) overrideRow(index, h) })
    if (!vertical) {
      indicator(guide, direction === 'left' ? controlColumnWidth : columnBoundaryOffset(controlColumnWidth, widths, colIndex, widths[colIndex]!))
      if (!deferColumnResize) widths.forEach((width, i) => overrideCol(i, width))
    }

    function update(pointer: PointerEvent, commit: boolean) {
      // An outside edit may have replaced or moved the table during the drag.
      if (commit && editor.api.node(tablePath)?.[0] !== node) return
      if (vertical) {
        const next = roundTableSizeToStep(height + pointer.clientY - startY, undefined)
        if (commit) setTableRowSize(editor, { rowIndex, height: next }, { at: tablePath })
        else overrideRow(rowIndex, next)
        return
      }
      const delta = pointer.clientX - startX
      const initial = widths[colIndex]!
      if (direction === 'left') {
        const next = calculateMarginResize({ initialColumnWidth: initial, initialMarginLeft: marginLeft, delta, minColumnWidth })
        if (commit) {
          const colSizes = widths.slice()
          colSizes[colIndex] = next.columnWidth
          editor.tf.setNodes({ colSizes, marginLeft: next.marginLeft }, { at: tablePath })
        } else {
          indicator(guide, controlColumnWidth + next.marginLeft - marginLeft)
          if (!deferColumnResize) {
            overrideMargin(next.marginLeft)
            overrideCol(colIndex, next.columnWidth)
          }
        }
        return
      }
      const { currentWidth, nextWidth } = calculateAdjacentColumnResize({
        currentInitial: initial, nextInitial: widths[colIndex + 1], delta, minColumnWidth,
      })
      if (commit) {
        const colSizes = widths.slice()
        colSizes[colIndex] = currentWidth
        if (nextWidth !== undefined) colSizes[colIndex + 1] = nextWidth
        editor.tf.setNodes({ colSizes }, { at: tablePath })
      } else {
        indicator(guide, columnBoundaryOffset(controlColumnWidth, widths, colIndex, currentWidth))
        if (!deferColumnResize) {
          overrideCol(colIndex, currentWidth)
          if (nextWidth !== undefined) overrideCol(colIndex + 1, nextWidth)
        }
      }
    }

    const cancel = trackResize(event.pointerId, update, () => {
      session.current = null
      if (row) delete row.dataset.tableResizing
      indicator(guide)
      if (vertical) overrideRow(rowIndex, null)
      if (direction === 'left') overrideMargin(null)
      if (!deferColumnResize) widths.forEach((_, i) => overrideCol(i, null))
      frozen.forEach((h, i) => { if (h) overrideRow(i, null) })
    })
    session.current = { kind: 'drag', cancel }
  }

  return {
    disableMarginLeft, startResize,
    setResizePreview(event, handle) {
      const wrapper = wrapperRef.current
      if (!wrapper || session.current?.kind === 'drag' || handle.direction === 'bottom') return
      session.current = { kind: 'hover', key: handle.handleKey }
      const rect = event.currentTarget.getBoundingClientRect()
      indicator(hoverIndicatorRef.current, rect.left - wrapper.getBoundingClientRect().left + rect.width / 2)
    },
    clearResizePreview(key) {
      if (session.current?.kind !== 'hover' || session.current.key !== key) return
      session.current = null
      indicator(hoverIndicatorRef.current)
    },
  }
}
