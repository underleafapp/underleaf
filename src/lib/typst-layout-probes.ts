import { LAYOUT_PROBE_SELECTOR, layoutProbeDiagnostics } from "@underleaf/document-export/typst/layout-probes"
import type { TypstDiagnostic } from "./compile-errors"

const MAX_PROBES = 10_000
/** Only sources with a probe call site pay for the second query pass. */
const HAS_PROBE_CALLS = /#ul-check-(?:width|table)\(|\bul-probe\("/

/** The slice of the web compiler used here: a world that can compile, then query. */
export interface LayoutProbeWorld {
  compile(options?: { diagnostics?: "none" }): unknown
  query(options: { selector: string; field: string }): Promise<unknown>
}

export interface LayoutProbeCompiler {
  runWithWorld<T>(options: { mainFilePath: string }, callback: (world: LayoutProbeWorld) => Promise<T>): Promise<T>
}

/**
 * Block-scoped layout warnings for the source just compiled, matching what the
 * Node renderer reports. Probes are queried from a new world over the same
 * sources, so Typst's memoized layout is reused. Any
 * failure yields no diagnostics: layout notes must never fail a preview.
 * `guards` are promises that reject on timeout or abort so the compile lock
 * is released even if the query hangs.
 */
export async function queryLayoutDiagnostics(
  compiler: LayoutProbeCompiler,
  mainFilePath: string,
  source: string,
  guards: ReadonlyArray<Promise<never>> = [],
): Promise<TypstDiagnostic[]> {
  if (!HAS_PROBE_CALLS.test(source)) return []
  try {
    const values = await Promise.race([compiler.runWithWorld({ mainFilePath }, async (world) => {
      // A fresh world has no document yet (`query` on it throws "document is
      // not compiled"); compiling reuses Typst's memoized layout.
      await world.compile({ diagnostics: "none" })
      return world.query({ selector: LAYOUT_PROBE_SELECTOR, field: "value" })
    }), ...guards])
    return Array.isArray(values) ? layoutProbeDiagnostics(values.slice(0, MAX_PROBES)) : []
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error
    return []
  }
}
