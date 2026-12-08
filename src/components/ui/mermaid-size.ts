/**
 * The widest an unsized diagram is drawn, as the PDF draws it (`figure_svg` in
 * crates/underleaf-typst/src/convert.rs): its natural size with the 0.9 shrink,
 * and no taller than 10.5 cm. The text width caps it as well (CSS does that).
 * Undefined when the SVG gives no size.
 */
const MAX_HEIGHT_PX = (10.5 * 96) / 2.54
const SHRINK = 0.9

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
  return Math.min(size[0] * SHRINK, (MAX_HEIGHT_PX * size[0]) / size[1])
}
