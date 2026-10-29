import type { TypstDiagnostic } from "./types"
import { typstWriter } from "./typst-writer"

/**
 * Layout probes are invisible Typst `metadata` markers that a block emits so
 * the compiler can report layout facts back after rendering:
 *
 * - `overflow:<part>` — unbreakable content was wider than the space it got
 * - `<span>:start` / `<span>:end` — the two ends of something that must stay
 *   on one page; different pages mean it split
 *
 * Query them with `<underleaf-layout-probe>` and pass the values to
 * `layoutProbeDiagnostics`.
 */
export const LAYOUT_PROBE_LABEL = "underleaf-layout-probe"
export const LAYOUT_PROBE_SELECTOR = `<${LAYOUT_PROBE_LABEL}>`

export interface LayoutProbe {
  block: string
  marker: string
  page: number
}

/**
 * Block-scoped Typst helpers: `ul-probe(marker)` emits a marker, `ul-fit`
 * reports content wider than its cell, and `ul-min-width` reports a region
 * narrower than `minWidth`.
 */
export function layoutProbeHelpers(blockId: string | undefined, minWidth: string): string[] {
  const id = typstWriter.string(blockId ?? "")
  return [
    `  #let ul-probe(marker) = context [#metadata((block: "${id}", marker: marker, page: here().page())) ${LAYOUT_PROBE_SELECTOR}]`,
    `  #let ul-fit(part, body) = layout(size => { if measure(body).width > size.width + 0.5pt { ul-probe("overflow:" + part) }; body })`,
    `  #let ul-min-width(part, body) = layout(size => { if size.width < ${minWidth} { ul-probe("overflow:" + part) }; body })`,
  ]
}

export function isLayoutProbe(value: unknown): value is LayoutProbe {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return typeof record.block === "string" && record.block.length <= 256
    && typeof record.marker === "string" && record.marker.length <= 128
    && Number.isSafeInteger(record.page) && (record.page as number) >= 1
}

function spanLabel(span: string): string {
  const row = /^row:(\d+)$/.exec(span)
  return row ? `Line item ${Number(row[1]) + 1}` : `The ${span} section`
}

function pageRange(pages: readonly number[]): string {
  const sorted = [...new Set(pages)].sort((a, b) => a - b)
  return sorted.length === 1 ? `page ${sorted[0]}` : `pages ${sorted.join(", ")}`
}

/**
 * Turn raw probes into one diagnostic per (block, problem). Malformed probes
 * are ignored: they come from compiled document output, not from us.
 */
export function layoutProbeDiagnostics(probes: readonly unknown[]): TypstDiagnostic[] {
  const overflow = new Map<string, { blockId: string; part: string; pages: number[] }>()
  const spans = new Map<string, { blockId: string; span: string; start?: number; end?: number }>()
  for (const probe of probes) {
    if (!isLayoutProbe(probe)) continue
    if (probe.marker.startsWith("overflow:")) {
      const part = probe.marker.slice("overflow:".length)
      const key = `${probe.block}\u0000${part}`
      const entry = overflow.get(key) ?? { blockId: probe.block, part, pages: [] }
      entry.pages.push(probe.page)
      overflow.set(key, entry)
      continue
    }
    const edge = /^(.+):(start|end)$/.exec(probe.marker)
    if (!edge) continue
    const key = `${probe.block}\u0000${edge[1]}`
    const entry = spans.get(key) ?? { blockId: probe.block, span: edge[1] }
    entry[edge[2] as "start" | "end"] = probe.page
    spans.set(key, entry)
  }

  const diagnostics: TypstDiagnostic[] = []
  for (const { blockId, part, pages } of overflow.values()) {
    diagnostics.push({
      severity: "warning",
      phase: "layout",
      ...(blockId ? { blockId } : {}),
      message: `Content in "${part}" is wider than the space available on ${pageRange(pages)}; text may overlap.`,
    })
  }
  for (const { blockId, span, start, end } of spans.values()) {
    if (start === undefined || end === undefined || start === end) continue
    diagnostics.push({
      severity: "warning",
      phase: "layout",
      ...(blockId ? { blockId } : {}),
      message: `${spanLabel(span)} is split across pages ${start}–${end}.`,
    })
  }
  return diagnostics
}
