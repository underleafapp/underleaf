/** Measurements from the settled print sheet, before it is cut into page copies.
 * Coordinates are CSS pixels from the top of the sheet, including page margins. */
export interface QualityInput {
  heightPx: number
  widthPx: number
  marginPx: number
  pageCount: number
  hasCover: boolean
  chapterBreaks: boolean
}

export interface QualityBlock {
  blockId: string
  kind: string
  top: number
  bottom: number
  lines?: number[]
  figureWidth?: number
  body?: { font: string; size: number; indent: number; align: string; length: number }
}

export interface Finding {
  code: string
  severity: "error" | "warning"
  page: number
  blockId: string | null
  message: string
  suggestion: string
  /** Measured alternative proportions; tested by the optimizer before applying. */
  colSizes?: number[]
  suggestedWidth?: number
}

export function collectQuality(size: QualityInput) {
  const issues: Finding[] = []
  const seen = new Set<string>()
  const review = new Map<number, number>()
  let errors = 0
  const pageAt = (y: number) => Math.max(1, Math.min(size.pageCount, 1 + Math.floor(y / size.heightPx)))
  function add(code: string, page: number, blockId: string | null, message: string, suggestion: string, error = false, alternatives?: Pick<Finding, "colSizes" | "suggestedWidth">) {
    const key = JSON.stringify([code, page, blockId])
    if (seen.has(key)) return
    seen.add(key)
    if (error) errors++
    review.set(page, (review.get(page) ?? 0) + (error ? 1000 : 1))
    const item: Finding = { code, page, blockId, message, suggestion, severity: error ? "error" : "warning", ...alternatives }
    if (issues.length < 100) issues.push(item)
    else if (error) {
      const replace = issues.findIndex(i => i.severity === "warning")
      if (replace >= 0) issues[replace] = item
    }
  }

  function finish(blocks: QualityBlock[]) {
    const { marginPx, heightPx, pageCount } = size
    const usable = heightPx - 2 * marginPx
    const last = new Map<number, number>()
    const first = new Map<number, QualityBlock>()
    const deliberate = new Set<number>()
    const bodies = blocks.filter(b => b.body && b.body.length >= 60)
    const baseFont = dominant(bodies.map(b => b.body!.font))
    const baseIndent = dominant(bodies.map(b => b.body!.indent))
    const baseAlign = dominant(bodies.map(b => b.body!.align))
    let previous: QualityBlock | undefined
    let forced = false
    for (const b of blocks) {
      if (b.kind === "pagebreak") { forced = true; continue }
      const start = pageAt(b.top + 0.5)
      const end = pageAt(Math.max(b.top, b.bottom - 0.5))
      if (forced || (size.chapterBreaks && b.kind === "h1")) {
        for (let p = previous ? pageAt(previous.bottom - 0.5) : 1; p < start; p++) deliberate.add(p)
        previous = undefined
      }
      forced = false
      if (previous) {
        const prior = pageAt(previous.bottom - 0.5)
        if (/^h[1-6]$/.test(previous.kind) && prior < start) {
          add("stranded-heading", prior, previous.blockId, "The heading ends the page without its following block.", "Keep the heading and the first lines together.")
        }
        if (prior === start && b.top - previous.bottom > usable * 0.18) {
          add("large-gap", start, b.blockId, `${Math.round(b.top - previous.bottom)} px of space precede this block.`, "Check blank paragraphs or extra spacing before this block.")
        }
        if (previous.bottom - b.top > 4 && prior === start) {
          add("block-overlap", start, b.blockId, `This block overlaps the preceding block by ${Math.round(previous.bottom - b.top)} px.`, "Check block heights, offsets and wrapping.")
        }
      }
      previous = b
      for (let p = start; p <= end; p++) {
        if (!first.has(p)) first.set(p, b)
        last.set(p, Math.max(last.get(p) ?? 0, Math.min(usable, b.bottom - (p - 1) * heightPx - marginPx)))
      }
      if (b.lines && b.lines.length >= 2) {
        const counts = new Map<number, number>()
        for (const y of b.lines) counts.set(pageAt(y), (counts.get(pageAt(y)) ?? 0) + 1)
        if (counts.size > 1) for (const [page, count] of counts) {
          if (count === 1) add("isolated-line", page, b.blockId, "One line of a split paragraph is alone on this page.", "Adjust paragraph spacing or the preceding figure.")
        }
      }
      if (b.body && b.body.length >= 60) {
        if (baseFont && b.body.font !== baseFont) add("inconsistent-font", start, b.blockId, "This paragraph uses a different typeface from most body text.", "Check whether the font override is intentional.")
        if ((baseIndent !== undefined && Math.abs(b.body.indent - baseIndent) > 22) || (baseAlign && b.body.align !== baseAlign)) {
          add("inconsistent-alignment", start, b.blockId, "This paragraph differs from the usual body alignment or indentation.", "Check indentation and alignment against adjacent paragraphs.")
        }
        if (b.lines && b.lines.length >= 4 && b.body.length / b.lines.length > 105) {
          add("long-lines", start, b.blockId, `This paragraph averages ${Math.round(b.body.length / b.lines.length)} characters per line.`, "Consider a narrower text column or wider page margins.")
        }
      }
    }
    for (let p = size.hasCover ? 2 : 1; p <= pageCount; p++) {
      const fill = (last.get(p) ?? 0) / usable
      if (!last.has(p)) {
        if (blocks.length && (first.has(p - 1) || p > 1)) {
          add("blank-page", p, null, "No body content was measured on this page.", "Check for consecutive page breaks or an empty trailing paragraph.")
        }
      } else if (!deliberate.has(p) && p < pageCount && fill < 0.6 && first.has(p + 1)) {
        const next = first.get(p + 1)!
        const width = figureFit(next, usable * (1 - fill) - 36)
        add("excessive-whitespace", p, next.blockId, `${Math.round((1 - fill) * 100)}% of the text area is unused below the last block. The next block is ${next.kind}.`,
          width ? `Try ${width}% width for the next figure and recheck the caption.` : "Review the next block and check whether tighter spacing helps.", false, { suggestedWidth: width })
      } else if (p === pageCount && p > (size.hasCover ? 2 : 1) && fill < 0.14 && !deliberate.has(p - 1)) {
        add("sparse-last-page", p, first.get(p)!.blockId, `Only ${Math.round(fill * 100)}% of the last page is used.`, "Try tighter spacing to bring this material onto the preceding page.")
      }
    }
    const reviewPages = [...review.keys()].sort((a, b) => review.get(b)! - review.get(a)! || a - b).slice(0, 24)
    return { issues, errors, warnings: seen.size - errors, reviewPages, truncated: seen.size > issues.length, pagesWithIssues: review.size }
  }
  return { add, finish, pageAt }
}

/** Reduce a figure only modestly, relative to its actual printed width. */
function figureFit(block: QualityBlock, available: number) {
  if (!block.figureWidth) return
  const scale = Math.min(0.98, available / (block.bottom - block.top))
  const width = Math.floor(scale * block.figureWidth)
  return width >= 50 && scale >= 0.8 ? width : undefined
}

function dominant<T>(values: T[]): T | undefined {
  if (values.length < 5) return
  const counts = new Map<T, number>()
  for (const value of values) {
    const n = (counts.get(value) ?? 0) + 1
    if (n >= values.length * 0.8) return value
    counts.set(value, n)
  }
}

/** Work only with opaque computed sRGB colors. Gradients and images need visual review. */
function luminance(color: string) {
  const rgb = color.match(/^rgb\((\d+), (\d+), (\d+)\)$/)
  if (!rgb) return
  return [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
    const v = Number(rgb[i + 1]) / 255
    return sum + weight * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  }, 0)
}

export function contrast(ink: string, background: string) {
  const a = luminance(ink), b = luminance(background)
  if (a === undefined || b === undefined) return
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

function backgroundOf(text: Element, sheet: Element, paper: string) {
  for (let node: Element | null = text; node && node !== sheet; node = node.parentElement) {
    const style = getComputedStyle(node)
    if (style.backgroundImage !== "none") return ""
    if (style.backgroundColor !== "rgba(0, 0, 0, 0)") return style.backgroundColor
  }
  return paper
}

/** Collapse inline marks on the same line. Text ranges exclude the block's own
 * rectangle and the empty spacers the paginator inserted between pages. */
function lineCenters(element: Element, origin: number) {
  const lines: number[] = []
  const range = document.createRange()
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent?.trim() || node.parentElement?.closest("svg, .katex, [aria-hidden=true]")) continue
    range.selectNodeContents(node)
    for (const rect of range.getClientRects()) {
      if (rect.width <= 0 || rect.height <= 0) continue
      const y = (rect.top + rect.bottom) / 2 - origin
      if (!lines.length || Math.abs(y - lines[lines.length - 1]!) > rect.height * 0.55) lines.push(y)
    }
  }
  return lines
}

/** Check the number itself: a value and its unit may legitimately occupy two lines. */
function wrappedNumber(cell: Element) {
  const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.parentElement?.closest("svg, .katex, [aria-hidden=true]")) continue
    for (const match of (node.textContent ?? "").matchAll(/\d+(?:[.,]\d+)*/g)) {
      if (match[0].length < 2) continue
      range.setStart(node, match.index)
      range.setEnd(node, match.index + match[0].length)
      const boxes = Array.from(range.getClientRects()).filter(r => r.width && r.height)
      if (boxes.some(r => Math.abs(r.top - boxes[0]!.top) > r.height * 0.55)) return true
    }
  }
  return false
}

function inspectTable(table: HTMLTableElement, id: string, origin: number, report: ReturnType<typeof collectQuality>) {
  const widths: number[] = [], needs: number[] = []
  let cramped = -1, page = 0, maxLines = 0, simple = true
  for (const row of table.rows) {
    const cells = Array.from(row.cells).filter(c => c.getAttribute("role") !== "presentation")
    if (widths.length && cells.length !== widths.length) simple = false
    cells.forEach((cell, col) => {
      if (cell.colSpan !== 1 || cell.rowSpan !== 1) simple = false
      widths[col] ??= cell.getBoundingClientRect().width
      const lines = lineCenters(cell, origin)
      const p = report.pageAt(lines[0] ?? cell.getBoundingClientRect().top - origin)
      const overflow = cell.scrollWidth - cell.clientWidth
      if (overflow > 3) report.add("cell-overflow", p, id, `Table column ${col + 1} overflows by ${overflow} px.`, "Widen the column or wrap long unbroken text.", true)
      const length = cell.textContent?.trim().length ?? 0
      if (lines.length > 1 && wrappedNumber(cell)) {
        report.add("wrapped-number", p, id, `A number in table column ${col + 1} breaks across lines.`, "Widen the column or shorten its neighboring headings.")
      }
      needs[col] = Math.max(needs[col] ?? 0, Math.sqrt(Math.min(length, 180) + 5))
      if (lines.length > maxLines && lines.length >= 3 && length / lines.length < (lines.length === 3 ? 10 : 16)) {
        maxLines = lines.length
        cramped = col
        page = p
      }
    })
  }
  if (cramped >= 0) {
    const total = needs.reduce((sum, n) => sum + n, 0)
    const sizes = simple && widths.length > 1 && widths.length <= 24
      ? needs.map(n => Math.round(1000 * n / total)) : undefined
    report.add("cramped-column", page, id, `Column ${cramped + 1} wraps a short cell into ${maxLines} lines.`, "Rebalance column widths to give wrapped text more room.", false, { colSizes: sizes })
  }
}

export function measureQuality(sheet: HTMLElement, size: QualityInput, content: readonly { id?: unknown; type?: unknown; listStyleType?: unknown }[]) {
  const report = collectQuality(size)
  const origin = sheet.getBoundingClientRect()
  const paper = sheet.querySelector(size.hasCover ? '[data-page-sheet="2"]' : "[data-page-sheet]")
  const paperStyle = paper && getComputedStyle(paper)
  const background = paperStyle?.backgroundImage === "none" ? paperStyle.backgroundColor : ""
  const blocks: QualityBlock[] = []
  const nodes = new Map(content.map(n => [n.id, n]))
  const elements = sheet.querySelector("[data-slate-editor]")?.children ?? []
  Array.from(elements).forEach((outer, index) => {
    const inner = outer.matches("[data-slate-node=element]") ? outer : outer.querySelector("[data-slate-node=element]") ?? outer
    const id = inner.getAttribute("data-block-id") ?? outer.getAttribute("data-block-id") ?? outer.querySelector("[data-block-id]")?.getAttribute("data-block-id")
    const node = nodes.get(id) ?? content[index]
    const blockId = String(node?.id ?? id ?? "")
    const kind = String(node?.type ?? inner.tagName.toLowerCase())
    const rect = inner.getBoundingClientRect()
    const top = rect.top - origin.top, bottom = rect.bottom - origin.top
    const page = report.pageAt(top + 0.5)
    const block: QualityBlock = { blockId, kind, top, bottom }
    if (kind === "pagebreak") { blocks.push(block); return }
    const failure = (inner.matches("[data-print-problem]") ? inner : inner.querySelector("[data-print-problem]"))?.getAttribute("data-print-problem")
    if (failure) report.add("print-problem", page, blockId, failure.slice(0, 300), "Repair the source block or missing asset before printing.", true)
    const text = inner.textContent?.trim() ?? ""
    if (rect.height < 1 || (kind === "p" && !text && !inner.querySelector("img,svg"))) return
    blocks.push(block)
    const prose = kind === "p" && !node?.listStyleType
    if (prose) {
      const style = getComputedStyle(inner)
      block.lines = lineCenters(inner, origin.top)
      for (const center of block.lines) {
        const y = center % size.heightPx
        if (y < size.marginPx - 2 || y > size.heightPx - size.marginPx + 2) {
          report.add("margin-overflow", report.pageAt(center), blockId, "A line of body text extends into a page margin.", "Check line spacing and page breaks.")
        }
      }
      const firstRun = inner.querySelector("[data-slate-string]")
      const bodyStyle = firstRun ? getComputedStyle(firstRun) : style
      block.body = { length: text.length, font: bodyStyle.fontFamily, size: parseFloat(bodyStyle.fontSize), align: style.textAlign, indent: Math.round(rect.left - origin.left + parseFloat(style.paddingLeft) + (parseFloat(style.textIndent) || 0)) }
      if (block.lines.length >= 8 && parseFloat(style.lineHeight) < block.body.size * 1.18) {
        report.add("dense-text", page, blockId, "A long paragraph has less than 1.18× line height.", "Increase line spacing for readability.")
      }
    }
    if (prose || /^h[1-6]$/.test(kind) || kind === "table") {
      const runs = inner.querySelectorAll("[data-slate-string]")
      for (const run of runs) {
        if (!run.textContent?.trim() || run.closest("sup,sub,.katex")) continue
        const style = getComputedStyle(run)
        const font = parseFloat(style.fontSize)
        const ratio = contrast(style.color, backgroundOf(run, sheet, background))
        const p = report.pageAt(run.getBoundingClientRect().top - origin.top)
        if (font < (kind === "table" ? 10.5 : 11.9)) report.add("small-text", p, blockId, `Text prints at ${(font * 0.75).toFixed(1)} pt.`, "Check the font size or remove a local size override.")
        if (ratio !== undefined && ratio < (font >= 24 || (font >= 18.66 && Number(style.fontWeight) >= 700) ? 3 : 4.5)) {
          report.add("low-contrast", p, blockId, `Text contrast is ${ratio.toFixed(2)}:1.`, "Use a stronger text color on this background.")
        }
      }
    }
    const tables = inner instanceof HTMLTableElement ? [inner] : inner.querySelectorAll("table")
    for (const table of tables) inspectTable(table, blockId, origin.top, report)
    if (kind === "column_group") {
      const heights = Array.from(inner.querySelectorAll(":scope > div > [data-slate-node=element]")).map(c => c.lastElementChild?.getBoundingClientRect().bottom ?? rect.top)
      if (heights.length > 1 && Math.max(...heights) - Math.min(...heights) > size.heightPx * 0.23) {
        report.add("unbalanced-columns", page, blockId, "Side-by-side columns end more than 23% of a page apart.", "Review the column shares or redistribute text.")
      }
    }
    // Hidden toolbar icons have an empty rect at the viewport origin. Counting
    // one as a figure reports the full page margin as overflow on code blocks.
    const visual = Array.from(inner.querySelectorAll("img,svg:not(.katex svg),canvas"))
      .filter(el => !el.closest("[data-underleaf-ui]"))
      .map(el => el.getBoundingClientRect()).find(box => box.width > 0 && box.height > 0)
    const caption = inner.querySelector("figcaption")?.getBoundingClientRect()
    if (visual && visual.width > 0 && rect.width > 0) block.figureWidth = Math.min(100, 100 * visual.width / rect.width)
    const suggestedWidth = figureFit(block, (size.heightPx - 2 * size.marginPx) * 0.85)
    if (visual && caption && report.pageAt(visual.bottom - origin.top - 1) < report.pageAt(caption.top - origin.top)) {
      report.add("detached-caption", page, blockId, "A figure and its caption print on different pages.", "Reduce the figure width or move the pair to the next page.", false, { suggestedWidth })
    }
    if (visual && visual.height > (size.heightPx - 2 * size.marginPx) * 0.88) {
      report.add("oversized-figure", page, blockId, "This figure uses over 88% of the page's text height.", "Check its width and leave enough room for its caption.", false, { suggestedWidth })
    }
    const labels: DOMRect[] = []
    for (const label of inner.querySelectorAll<SVGTextElement>("svg text")) {
      const matrix = label.getScreenCTM()
      if (!matrix || !label.textContent?.trim()) continue
      const px = parseFloat(getComputedStyle(label).fontSize) * Math.hypot(matrix.c, matrix.d)
      if (px > 0 && px < 9.3) {
        report.add("small-diagram-text", page, blockId, `A diagram label prints at ${(px * 0.75).toFixed(1)} pt.`, "Increase the figure width or split the diagram.")
      }
      if (labels.length >= 256 || matrix.b || matrix.c) continue
      const box = label.getBoundingClientRect()
      if (!box.width || !box.height) continue
      const viewport = label.ownerSVGElement?.getBoundingClientRect()
      if (viewport && (box.left < viewport.left - 2 || box.right > viewport.right + 2 || box.top < viewport.top - 2 || box.bottom > viewport.bottom + 2)) {
        report.add("diagram-overflow", page, blockId, "A diagram label extends outside the graphic.", "Shorten or move the label inside the diagram.")
      }
      if (labels.some(r => Math.min(box.right, r.right) - Math.max(box.left, r.left) > 3 &&
        Math.min(box.bottom, r.bottom) - Math.max(box.top, r.top) > Math.min(box.height, r.height) * 0.35)) {
        report.add("label-overlap", page, blockId, "Two diagram labels overlap.", "Shorten the labels or give the diagram more room.")
      }
      labels.push(box)
    }
    const excess = Math.max(Math.max(rect.right, visual?.right ?? 0) - origin.left - size.widthPx + size.marginPx,
      origin.left + size.marginPx - Math.min(rect.left, visual?.left ?? rect.left))
    if (excess > 3 || inner.scrollWidth > inner.clientWidth + 3) {
      report.add("horizontal-overflow", page, blockId, `Content extends ${Math.ceil(Math.max(excess, inner.scrollWidth - inner.clientWidth))} px beyond its available width.`, "Wrap long lines or resize the block to the text width.", true)
    }
    for (const box of [inner, ...inner.querySelectorAll("pre, td, th, [data-slate-node=element]")]) {
      const css = getComputedStyle(box)
      if ((box.scrollWidth > box.clientWidth + 3 && /hidden|clip|auto|scroll/.test(css.overflowX)) ||
          (box.scrollHeight > box.clientHeight + 3 && /hidden|clip|auto|scroll/.test(css.overflowY))) {
        report.add("text-clipped", report.pageAt(box.getBoundingClientRect().top - origin.top), blockId, "Content exceeds a clipped or scrollable box in print.", "Wrap the text or make the containing box larger.", true)
        break
      }
    }
  })
  return report.finish(blocks)
}
