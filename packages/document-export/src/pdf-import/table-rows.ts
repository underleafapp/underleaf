import type { RawLine } from "./line-model"

/**
 * Row-group table detection for the deterministic engine.
 *
 * `buildLines` deliberately keeps side-by-side fragments as separate lines
 * (that's what makes column reordering possible), so a table ROW is a group
 * of lines sharing a baseline. A table is a run of >= 3 row groups where the
 * same fragment x-starts recur in every group — i.e. left-aligned columns.
 *
 * The page assembler uses `findTableRowGroups` to protect table rows from
 * column reordering (a 2-column table would otherwise be read column-first);
 * the classifier uses it to emit table items.
 */

export interface RowGroup {
  y: number
  lines: RawLine[]
}

const ROW_TOLERANCE = 3
const COLUMN_TOLERANCE = 3

export function groupRows(lines: RawLine[], tolerance = ROW_TOLERANCE): RowGroup[] {
  const groups: RowGroup[] = []
  for (const line of lines) {
    const last = groups[groups.length - 1]
    if (last && Math.abs(line.y - last.y) <= tolerance) {
      last.lines.push(line)
    } else {
      groups.push({ y: line.y, lines: [line] })
    }
  }
  return groups
}

export function sharedColumnStarts(groups: RowGroup[], tolerance = COLUMN_TOLERANCE): number[] {
  const firstStarts = groups[0].lines.flatMap((l) => l.fragments.map((f) => f.x))
  const shared: number[] = []
  for (const start of firstStarts) {
    const inAll = groups.every((g) =>
      g.lines.some((l) => l.fragments.some((f) => Math.abs(f.x - start) <= tolerance)),
    )
    if (inAll) shared.push(start)
  }
  return [...new Set(shared)].sort((a, b) => a - b)
}

function isTableGroup(groups: RowGroup[]): boolean {
  if (groups.length < 3) return false
  return sharedColumnStarts(groups).length >= 2
}

/**
 * Find maximal table runs within pre-grouped row groups (see `groupRows`).
 * Returns the row groups that belong to tables, in order. A table run grows
 * while consecutive row groups share column starts; a non-table group breaks
 * the run. Row groups that are not part of any table are not returned.
 *
 * Callers must pass the same group objects they compare against — the
 * returned groups are the input references, so membership checks by
 * reference work.
 */
export function findTableRowGroups(groups: RowGroup[]): RowGroup[] {
  const tableGroups: RowGroup[] = []
  let i = 0
  while (i < groups.length) {
    // A table needs at least 3 consecutive row groups sharing a column grid.
    if (!isTableGroup(groups.slice(i, i + 3))) {
      i++
      continue
    }
    let runEnd = i + 2
    while (runEnd + 1 < groups.length && isTableGroup(groups.slice(i, runEnd + 2))) {
      runEnd++
    }
    tableGroups.push(...groups.slice(i, runEnd + 1))
    i = runEnd + 1
  }
  return tableGroups
}

/** Build cell strings for a row group given shared column starts. */
export function rowGroupCells(group: RowGroup, columns: number[]): string[] {
  const fragments = group.lines
    .flatMap((l) => l.fragments)
    .sort((a, b) => a.x - b.x)
  const cells: string[] = Array.from({ length: columns.length }, () => "")
  for (const frag of fragments) {
    let cell = 0
    for (let c = 1; c < columns.length; c++) {
      if (frag.x >= columns[c] - COLUMN_TOLERANCE) cell = c
      else break
    }
    if (cell >= cells.length) cell = cells.length - 1
    cells[cell] += (cells[cell] ? " " : "") + frag.text
  }
  return cells
}
