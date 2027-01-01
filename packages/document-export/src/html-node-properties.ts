/** HTML dimensions use CSS pixels, as do Plate's resize controls. */
function pixels(value: string | null): number | undefined {
  if (!value || !/^\d+(?:\.\d+)?(?:px)?$/.test(value.trim())) return
  const number = Number.parseFloat(value)
  return Number.isFinite(number) && number > 0 ? Math.min(number, 10000) : undefined
}

export function htmlImageProperties(element: HTMLElement) {
  return {
    type: "img",
    url: element.getAttribute("src") ?? "",
    alt: element.getAttribute("alt") ?? "",
    width: pixels(element.style.width || element.getAttribute("width")),
  }
}

export function htmlTableProperties(element: HTMLElement) {
  const cells = Array.from(element.querySelector("tr")?.children ?? []) as HTMLElement[]
  const count = cells.reduce((total, cell) => total + Math.max(1, Number(cell.getAttribute("colspan")) || 1), 0)
  const tableWidth = pixels(element.style.width || element.getAttribute("width"))
  const columnWidths = Array.from(element.querySelectorAll<HTMLTableColElement>(":scope > colgroup > col"))
    .map((column) => column.style.width || column.getAttribute("width"))
  const allPercentages = columnWidths.every((width) => width?.trim().endsWith("%"))
  const columns = columnWidths.map((width) => pixels(allPercentages ? width?.trim().slice(0, -1) ?? null : width))
  const sizes = cells.flatMap((cell) => {
    const span = Math.max(1, Number(cell.getAttribute("colspan")) || 1)
    const width = pixels(cell.style.width || cell.getAttribute("width"))
    return Array.from({ length: span }, () => width ? width / span : tableWidth && count ? tableWidth / count : undefined)
  })
  const colSizes = columns.length ? columns : sizes
  return { type: "table", ...(colSizes.some((size) => size !== undefined) ? { colSizes } : {}) }
}

export function htmlRowProperties(element: HTMLElement) {
  return { type: "tr", size: pixels(element.style.height || element.getAttribute("height")) }
}

export function htmlCellProperties(element: HTMLElement) {
  const borders = Object.fromEntries(["top", "right", "bottom", "left"].flatMap((edge) => {
    const style = element.style.getPropertyValue(`border-${edge}-style`)
    const width = element.style.getPropertyValue(`border-${edge}-width`)
    if (!style && !width) return []
    return [[edge, {
      size: style === "none" || style === "hidden" ? 0 : pixels(width) ?? 1,
      color: element.style.getPropertyValue(`border-${edge}-color`) || "#d2d2d2",
      style,
    }]]
  }))
  const align = element.style.textAlign || element.getAttribute("align")
  return {
    type: element.tagName === "TH" ? "th" : "td",
    background: element.style.backgroundColor || undefined,
    ...(Object.keys(borders).length ? { borders } : {}),
    ...(["left", "center", "right", "justify"].includes(align ?? "") ? { align } : {}),
    colSpan: Math.max(1, Number(element.getAttribute("colspan")) || 1),
    rowSpan: Math.max(1, Number(element.getAttribute("rowspan")) || 1),
  }
}

export function htmlListProperties(element: HTMLElement) {
  const list = element.closest("ol, ul")
  const first = list?.querySelector(":scope > li") === element
  const restart = element.getAttribute("value") ?? (first ? list?.getAttribute("start") : null)
  let indent = Number(element.dataset.indent || element.getAttribute("aria-level"))
  if (!indent) {
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      if (parent.tagName === "OL" || parent.tagName === "UL") indent += 1
    }
  }
  const listRestart = restart !== null && restart !== undefined ? Number(restart) : undefined
  return {
    type: "p",
    indent: indent || 1,
    listStyleType: element.dataset.listStyleType
      || element.style.listStyleType
      || (list as HTMLElement | null)?.style.listStyleType
      || (list?.tagName === "OL" ? "decimal" : "disc"),
    ...(Number.isInteger(listRestart) ? { listRestart, listStart: listRestart } : {}),
    ...(element.dataset.listStyleType === "todo" ? { checked: element.dataset.checked === "true" } : {}),
  }
}

export function cellBorderStyles(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object") return {}
  return Object.fromEntries(Object.entries(value).flatMap(([edge, border]) => {
    if (!["top", "right", "bottom", "left"].includes(edge) || !border || typeof border !== "object") return []
    const { size, color, style } = border as Record<string, unknown>
    if (typeof size !== "number" || !Number.isFinite(size) || size < 0) return []
    const cssEdge = `${edge[0].toUpperCase()}${edge.slice(1)}`
    const cssValue = size === 0
      ? "none"
      : `${size}px ${style === "dashed" || style === "dotted" ? style : "solid"} ${typeof color === "string" ? color : "#d2d2d2"}`
    return [[`border${cssEdge}`, cssValue]]
  }))
}
