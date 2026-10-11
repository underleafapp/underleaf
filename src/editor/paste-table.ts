import type { PlateEditor } from 'platejs/react'
import type { TElement, Path } from 'platejs'

/** Paste a cell rectangle in one undo step, expanding and unmerging overlaps. */
export function pasteTableText(editor: PlateEditor, matrix: string[][], table: TElement, path: Path, anchor: Path, freshId: () => string) {
  const startRow = anchor[path.length]
  const physicalColumn = anchor[path.length + 1]
  const paragraph = (text = '') => ({ id: freshId(), type: 'p', children: [{ text }] })
  const emptyCell = (): TElement => ({ id: freshId(), type: 'td', children: [paragraph()] })
  const grid: Array<Array<{ cell: TElement; origin: boolean; row: number; col: number }>> = []
  let startColumn = physicalColumn
  let columns = 0
  table.children.forEach((rawRow, row) => {
    grid[row] ??= []
    let col = 0
    if (!Array.isArray(rawRow.children)) return
    rawRow.children.forEach((rawCell, index) => {
      while (grid[row][col]) col++
      if (row === startRow && index === physicalColumn) startColumn = col
      const cell = rawCell as TElement
      const attributes = cell.attributes as Record<string, unknown> | undefined
      const colspan = Math.min(100, Math.max(1, Number(cell.colspan ?? cell.colSpan ?? attributes?.colspan) || 1))
      const rowspan = Math.min(100, Math.max(1, Number(cell.rowspan ?? cell.rowSpan ?? attributes?.rowspan) || 1))
      for (let y = row; y < row + rowspan; y++) {
        grid[y] ??= []
        for (let x = col; x < col + colspan; x++) grid[y][x] = { cell, origin: row === y && col === x, row, col }
      }
      col += colspan
      columns = Math.max(columns, col)
    })
  })
  const width = Math.max(...matrix.map(row => row.length))
  const rowCount = Math.max(grid.length, startRow + matrix.length)
  const columnCount = Math.max(columns, startColumn + width)
  const overlaps = new Set<TElement>()
  for (let y = startRow; y < startRow + matrix.length; y++) for (let x = startColumn; x < startColumn + width; x++) {
    const entry = grid[y]?.[x]
    if (entry) overlaps.add(entry.cell)
  }
  let selectedColumn = 0
  const rows = Array.from({ length: rowCount }, (_, rowIndex) => {
    const original = table.children[rowIndex] as TElement | undefined
    const cells: TElement[] = []
    for (let colIndex = 0; colIndex < columnCount; colIndex++) {
      const entry = grid[rowIndex]?.[colIndex]
      if (entry && !entry.origin && !overlaps.has(entry.cell)) continue
      const cell = entry?.origin ? { ...entry.cell } : emptyCell()
      cell.id = typeof cell.id === 'string' ? cell.id : freshId()
      if (entry && overlaps.has(entry.cell)) {
        delete cell.colspan; delete cell.rowspan; delete cell.colSpan; delete cell.rowSpan
        if (cell.attributes) {
          const { colspan: _colspan, rowspan: _rowspan, ...attributes } = cell.attributes as Record<string, unknown>
          cell.attributes = attributes
        }
      }
      const text = matrix[rowIndex - startRow]?.[colIndex - startColumn]
      if (text !== undefined) cell.children = [paragraph(text)]
      if (rowIndex === startRow && colIndex === startColumn) selectedColumn = cells.length
      cells.push(cell)
    }
    return { ...(original ?? { type: 'tr' }), id: typeof original?.id === 'string' ? original.id : freshId(), children: cells }
  })
  editor.tf.withNewBatch(() => editor.tf.withoutNormalizing(() => {
    editor.tf.removeNodes({ at: path })
    editor.tf.insertNodes({ ...table, children: rows }, { at: path })
    editor.tf.select(editor.api.end([...path, startRow, selectedColumn]))
  }))
}
