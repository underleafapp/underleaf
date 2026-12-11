/**
 * Where Typst set each character of the document's text, page by page: what
 * the editor draws its caret and selection from and hit-tests clicks against
 * when Typst draws the pages. Pure geometry, in points from a page's top-left
 * corner; pages are 1-based.
 *
 * A text element is a top-level text block, a paragraph inside a table cell,
 * callout or column, or one line of a code block, named by its node id. Its
 * offsets are UTF-16 offsets into its text, Slate's offsets.
 */

export interface CaretLine {
  page: number
  top: number
  baseline: number
  bottom: number
  /** `[offset, x]`: a caret stop before each character Typst set and after the last, left to right. */
  stops: Array<[number, number]>
}

/** One page's text elements, in reading order of their first line. */
export type PageCarets = Array<[string, CaretLine[]]>

export interface CaretPoint {
  id: string
  offset: number
}

export interface CaretRect {
  page: number
  x: number
  top: number
  bottom: number
}

export function parsePageCarets(json: string): PageCarets {
  try {
    const value: unknown = JSON.parse(json)
    return Array.isArray(value) ? (value as PageCarets) : []
  } catch {
    return []
  }
}

/** The caret geometry of the pages on screen, with every element's lines gathered across pages. */
export class CaretMap {
  readonly byId = new Map<string, CaretLine[]>()

  constructor(readonly pages: ReadonlyArray<PageCarets | undefined>) {
    for (const page of pages) {
      for (const [id, lines] of page ?? []) {
        const known = this.byId.get(id)
        if (known) known.push(...lines)
        else this.byId.set(id, [...lines])
      }
    }
  }

  has(id: string): boolean {
    return this.byId.has(id)
  }

  /** Where the caret goes for an offset. At a line break the start of the next line wins, unless `before` (the end of the line, as after End). */
  rect(point: CaretPoint, before = false): CaretRect | undefined {
    const lines = this.byId.get(point.id)
    if (!lines?.length) return undefined
    const at = (line: CaretLine, x: number): CaretRect => ({ page: line.page, x, top: line.top, bottom: line.bottom })
    const exact = lines.filter((line) => line.stops.some((stop) => stop[0] === point.offset))
    if (exact.length) {
      const line = before ? exact[0]! : exact[exact.length - 1]!
      const stop = before ? line.stops.findLast((s) => s[0] === point.offset)! : line.stops.find((s) => s[0] === point.offset)!
      return at(line, stop[1])
    }
    // An offset Typst did not set (a space swallowed by a line break): the nearest stop before it.
    let best: { offset: number; rect: CaretRect } | undefined
    for (const line of lines) {
      for (const [offset, x] of line.stops) {
        if (offset <= point.offset && (!best || offset >= best.offset)) best = { offset, rect: at(line, x) }
      }
    }
    if (best) return best.rect
    const first = lines[0]!
    return at(first, first.stops[0]?.[1] ?? 0)
  }

  /** The line the caret is on, and the stop's index in it. */
  lineOf(point: CaretPoint, before = false): { line: CaretLine; index: number } | undefined {
    const rect = this.rect(point, before)
    const lines = this.byId.get(point.id)
    if (!rect || !lines) return undefined
    const line = lines.find((l) => l.page === rect.page && l.top === rect.top && l.stops.some((s) => s[1] === rect.x))
    if (!line) return undefined
    return { line, index: line.stops.findIndex((s) => s[1] === rect.x) }
  }

  /** The text under a point on a page: the nearest line (rows first), then the nearest stop on it. */
  hit(page: number, x: number, y: number): (CaretPoint & { distance: number; dy: number }) | undefined {
    let best: (CaretPoint & { distance: number; dy: number }) | undefined
    for (const [id, lines] of this.pages[page - 1] ?? []) {
      for (const line of lines) {
        if (!line.stops.length) continue
        const dy = y < line.top ? line.top - y : y > line.bottom ? y - line.bottom : 0
        const first = line.stops[0]![1]
        const last = line.stops[line.stops.length - 1]![1]
        const dx = x < first ? first - x : x > last ? x - last : 0
        const distance = dy * 1000 + dx
        if (best && distance >= best.distance) continue
        let nearest = line.stops[0]!
        for (const stop of line.stops) if (Math.abs(stop[1] - x) < Math.abs(nearest[1] - x)) nearest = stop
        best = { id, offset: nearest[0], distance, dy }
      }
    }
    return best
  }

  /** The start or end of the line the caret is on (Home and End). */
  lineBoundary(point: CaretPoint, edge: "start" | "end", before = false): CaretPoint | undefined {
    const found = this.lineOf(point, before)
    if (!found) return undefined
    const stop = edge === "start" ? found.line.stops[0] : found.line.stops[found.line.stops.length - 1]
    return stop ? { id: point.id, offset: stop[0] } : undefined
  }

  /**
   * The caret one line up or down, kept as near the goal column as the line allows. The next line is
   * the nearest below (or above) on the page that reaches across the goal column, in any element; at
   * the end of a page it is the first (or last) line of the next (or previous) page.
   */
  vertical(point: CaretPoint, direction: 1 | -1, goalX: number, before = false): CaretPoint | undefined {
    const found = this.lineOf(point, before)
    if (!found) return undefined
    const { line } = found
    const middle = (line.top + line.bottom) / 2
    const candidates = (page: number, filter: (l: CaretLine) => boolean): Array<[string, CaretLine]> => {
      const out: Array<[string, CaretLine]> = []
      for (const [id, lines] of this.pages[page - 1] ?? []) for (const l of lines) if (l.stops.length && filter(l)) out.push([id, l])
      return out
    }
    const reach = (l: CaretLine) => {
      const first = l.stops[0]![1]
      const last = l.stops[l.stops.length - 1]![1]
      return goalX < first ? first - goalX : goalX > last ? goalX - last : 0
    }
    const pick = (list: Array<[string, CaretLine]>, rowKey: (l: CaretLine) => number): [string, CaretLine] | undefined => {
      if (!list.length) return undefined
      // The nearest row, then within it the line nearest the goal column.
      const row = Math.min(...list.map(([, l]) => rowKey(l)))
      const inRow = list.filter(([, l]) => rowKey(l) - row < 2)
      return inRow.reduce((a, b) => (reach(b[1]) < reach(a[1]) ? b : a))
    }
    // Lines across the goal column come first, so a step down stays in its column.
    const step = (page: number, filter: (l: CaretLine) => boolean, rowKey: (l: CaretLine) => number) => {
      const all = candidates(page, filter)
      return pick(all.filter(([, l]) => reach(l) === 0), rowKey) ?? pick(all, rowKey)
    }
    let next =
      direction > 0
        ? step(line.page, (l) => l.top >= middle, (l) => l.top)
        : step(line.page, (l) => l.bottom <= middle, (l) => -l.bottom)
    for (let page = line.page + direction; !next && page >= 1 && page <= this.pages.length; page += direction) {
      next = direction > 0 ? step(page, () => true, (l) => l.top) : step(page, () => true, (l) => -l.bottom)
    }
    if (!next) return undefined
    const [id, target] = next
    let nearest = target.stops[0]!
    for (const stop of target.stops) if (Math.abs(stop[1] - goalX) < Math.abs(nearest[1] - goalX)) nearest = stop
    return { id, offset: nearest[0] }
  }

  /**
   * The highlight of a selection, as one box per line it covers. `ids` are the text elements the
   * selection reaches, in document order: the first from `start`, the last up to `end`.
   */
  selection(ids: string[], start: CaretPoint, end: CaretPoint): Array<{ page: number; left: number; right: number; top: number; bottom: number }> {
    const boxes: Array<{ page: number; left: number; right: number; top: number; bottom: number }> = []
    ids.forEach((id) => {
      const from = id === start.id ? start.offset : -Infinity
      const to = id === end.id ? end.offset : Infinity
      for (const line of this.byId.get(id) ?? []) {
        const inside = line.stops.filter((s) => s[0] >= from && s[0] <= to)
        if (inside.length === 0) continue
        let left = inside[0]![1]
        let right = inside[inside.length - 1]![1]
        // A line the selection runs on past reaches its end; one it came from reaches back to its start.
        if (to > line.stops[line.stops.length - 1]![0]) right = Math.max(right, line.stops[line.stops.length - 1]![1])
        if (right - left < 0.5 && from === to) continue
        if (right - left < 0.5) right = left + 3
        boxes.push({ page: line.page, left, right, top: line.top, bottom: line.bottom })
      }
    })
    return boxes
  }
}
