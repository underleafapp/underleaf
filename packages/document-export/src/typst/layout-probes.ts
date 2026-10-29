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
 * `layoutProbeDiagnostics`. Probes are emitted from the content a block
 * renders, so labels and numbering on that content are unaffected.
 */
export const LAYOUT_PROBE_LABEL = "underleaf-layout-probe"
export const LAYOUT_PROBE_SELECTOR = `<${LAYOUT_PROBE_LABEL}>`

export interface LayoutProbe {
  block: string
  marker: string
  page: number
}

/**
 * Document-level Typst helpers, defined once in the preamble:
 * `ul-probe(block, marker)` emits a marker, and `ul-check-width` reports
 * content wider than the space it gets (minus `reserve`, e.g. for an
 * equation number). Both render nothing visible.
 */
export const LAYOUT_PROBE_PREAMBLE = [
  `#let ul-probe(block, marker) = context [#metadata((block: block, marker: marker, page: here().page())) ${LAYOUT_PROBE_SELECTOR}]`,
  `#let ul-check-width(block, part, body, reserve: 0pt) = layout(size => if measure(body).width > size.width - reserve.to-absolute() + 0.5pt { ul-probe(block, "overflow:" + part) })`,
].join("\n")

/** Emit a width check for `body` (Typst content) owned by `blockId`. */
export function widthCheck(blockId: string, part: string, body: string, reserve?: string): string {
  return `#ul-check-width("${typstWriter.string(blockId)}", "${typstWriter.string(part)}", ${body}${reserve ? `, reserve: ${reserve}` : ""})`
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
