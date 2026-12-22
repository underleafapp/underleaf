const MAX_HEIGHT_PX = (10.5 * 96) / 2.54
const SHRINK = 0.9
const READABLE = 0.75

/** Below this share of the column, a diagram is laid out for a narrow space. */
const NARROW_SHARE = 0.6
const COLUMN_PX = 640

/** Whether a stored width (`"50%"`, or a number of pixels) gives a diagram only part of the column. */
export function isNarrowDiagram(width: unknown): boolean {
  if (typeof width === "string" && width.trim().endsWith("%")) return Number.parseFloat(width) <= NARROW_SHARE * 100
  const pixels = typeof width === "number" ? width : typeof width === "string" ? Number.parseFloat(width) : Number.NaN
  return Number.isFinite(pixels) && pixels <= NARROW_SHARE * COLUMN_PX
}

/**
 * The widest an unsized diagram is drawn: its natural size with the 0.9 shrink,
 * and no taller than 10.5 cm unless that would make its text too small to read.
 * The text width and the page height cap it as well (CSS does that).
 * Undefined when the SVG gives no size.
 */
export function diagramMaxWidth(svg: string): number | undefined {
  const head = svg.slice(0, 2048)
  const attr = (name: string) => new RegExp(`${name}="([^"]*)"`).exec(head)?.[1]
  let size: [number, number] | undefined
  const viewBox = attr("viewBox")
  if (viewBox) {
    const n = viewBox.split(/[\s,]+/).filter(Boolean).map(Number)
    if (n.length === 4 && n.every(Number.isFinite) && n[2]! > 0 && n[3]! > 0) size = [n[2]!, n[3]!]
  }
  if (!size) {
    const px = (value: string | undefined) => {
      const number = Number.parseFloat((value ?? "").replace(/px$/, ""))
      return Number.isFinite(number) && number > 0 ? number : undefined
    }
    const width = px(attr("width"))
    const height = px(attr("height"))
    if (width && height) size = [width, height]
  }
  if (!size) return undefined
  return size[0] * Math.min(SHRINK, Math.max(READABLE, MAX_HEIGHT_PX / size[1]))
}
