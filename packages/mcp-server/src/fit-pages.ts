import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import { AGENT_API_VERSION } from "@underleaf/contracts/agent/operations"

/**
 * `publishing.maxPages` (front matter `max-pages: 1`) is a constraint, not a hint: when a write
 * prints on more pages, the layout is tightened one step at a time (compact margins, single line
 * spacing, then smaller type down to the agent floor of 9 pt) and printed again until it fits.
 * Each step is an ordinary write, so the editor, the history and the PDF all agree. A resume that
 * grew a bullet stays on one page without the agent spending turns on presets and font sizes.
 */

type ApplyResult = Extract<Awaited<ReturnType<UnderleafAgentRuntime["operations"]["apply"]>>, { ok: true }>
type Actor = Parameters<UnderleafAgentRuntime["operations"]["apply"]>[1]
interface Printed { pages?: number; error?: string; warnings?: { code: string; severity: "warning" | "error" | "info"; message: string; path?: readonly string[] }[] }
interface Diagnostic { code: string; severity: "warning" | "info"; message: string }

const STEPS: ReadonlyArray<{ patch: Record<string, unknown>; skip: (publishing: Record<string, unknown>) => boolean; label: string }> = [
  { patch: { margin: "compact" }, skip: (p) => p.margin === "compact", label: "compact margins" },
  { patch: { lineSpacing: 1 }, skip: (p) => typeof p.lineSpacing === "number" && p.lineSpacing <= 1, label: "line spacing 1" },
  ...[10, 9.5, 9].map((size) => ({
    patch: { fontSize: size },
    skip: (p: Record<string, unknown>) => typeof p.fontSize === "number" && p.fontSize <= size,
    label: `${size} pt type`,
  })),
]

export async function fitToMaxPages(options: {
  runtime: UnderleafAgentRuntime
  actor: Actor
  result: ApplyResult
  printed: Printed
  render: () => Promise<Printed>
  signal?: AbortSignal
}): Promise<{ result: ApplyResult; printed: Printed; diagnostic?: Diagnostic }> {
  let { result, printed } = options
  if (printed.error || !printed.pages) return { result, printed }
  const target = result.target
  const captured = await options.runtime.documents.capture(target, options.signal).catch(() => undefined)
  const publishing = (captured?.document.publishing ?? {}) as Record<string, unknown>
  const maxPages = publishing.maxPages
  if (typeof maxPages !== "number" || printed.pages <= maxPages) return { result, printed }
  const applied: string[] = []
  let current = { ...publishing }
  for (const step of STEPS) {
    if (printed.pages! <= maxPages || options.signal?.aborted) break
    if (step.skip(current)) continue
    const fileDigest = result.fileDigest
    const next = await options.runtime.operations.apply({
      apiVersion: AGENT_API_VERSION, target,
      expectedRevision: fileDigest ? { fileDigest } : { revision: result.revision },
      operationId: `${result.operationId}:fit-${applied.length + 1}`,
      operations: [{ name: "updatePublishing", args: step.patch }],
      reason: `Fit to ${maxPages} page${maxPages === 1 ? "" : "s"}`,
    }, options.actor, options.signal)
    if (!next.ok) break
    const nextPrinted = await options.render()
    if (nextPrinted.error || !nextPrinted.pages) break
    current = { ...current, ...step.patch }
    applied.push(step.label)
    // Keep the agent's own diagnostics and changes; the fit only adds a publishing change.
    result = { ...next, diagnostics: result.diagnostics, changes: result.changes }
    printed = nextPrinted
  }
  const pages = `${maxPages} page${maxPages === 1 ? "" : "s"}`
  if (printed.pages! <= maxPages) {
    return { result, printed, diagnostic: { code: "fit-pages", severity: "info", message: `Tightened the layout to fit max-pages ${maxPages} (${applied.join(", ")}); nothing to do.` } }
  }
  return {
    result, printed,
    diagnostic: { code: "fit-pages-over", severity: "warning", message: `Prints on ${printed.pages} pages, over max-pages ${maxPages}, even at the tightest layout${applied.length ? ` (${applied.join(", ")})` : ""}. Shorten the text to fit ${pages}.` },
  }
}
