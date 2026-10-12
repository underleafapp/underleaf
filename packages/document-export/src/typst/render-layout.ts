import type { TElement } from "platejs"
import { visibleFallback } from "./render-common"
import type { TypstRenderContext } from "./types"

export function renderToggle(node: TElement, ctx: TypstRenderContext): string {
  const inner = ctx.services?.serializeBlockChildren(node, { ...ctx, inContainer: true }) || `#text(fill: luma(115))[Empty toggle]`
  return `#block(
  fill: rgb("#f8fafc"),
  stroke: (left: 2.5pt + rgb("#94a3b8"), rest: 0.5pt + rgb("#e2e8f0")),
  inset: (x: 10pt, y: 8pt),
  radius: (right: 4pt),
)[
  #text(fill: rgb("#64748b"))[▾ ] ${inner.replace(/\n/g, "\n  ")}
]`
}

function columnWidth(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return String(value)
  if (typeof value === "string") {
    const match = value.trim().match(/^(\d+(?:\.\d+)?)%$/)
    if (match) return match[1]
    const numeric = Number(value)
    if (Number.isFinite(numeric) && numeric > 0) return String(numeric)
  }
  return "1"
}

export function renderColumnGroup(node: TElement, ctx: TypstRenderContext): string {
  const record = node as Record<string, unknown>
  const cols = (Array.isArray(record.children) ? record.children : []).filter((child) => child && typeof child === "object") as TElement[]
  if (cols.length === 0) return visibleFallback(node, ctx, "Empty column group")
  const widths = cols.map((column) => columnWidth((column as Record<string, unknown>).width))
  const total = widths.reduce((sum, value) => sum + Number(value), 0)
  const columns = widths.map((value) => `${((Number(value) / total) * cols.length).toFixed(4)}fr`).join(", ")
  const bodies = cols.map((column) => `[#block[${(ctx.services?.serializeBlockChildren(column, { ...ctx, inContainer: true, inColumns: true }) ?? "").replace(/\n/g, "\n  ")}]]`)
  return `#grid(\n  columns: (${columns}),\n  gutter: 12pt,\n  ${bodies.join(",\n  ")}\n)`
}

export function renderColumn(node: TElement, ctx: TypstRenderContext): string {
  return ctx.services?.serializeBlockChildren(node, ctx) ?? ""
}
