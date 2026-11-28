import { readFile } from "node:fs/promises"
import type { DocumentTarget } from "@underleaf/contracts/agent/targets"
import { FORMAT_SPEC_SCHEMA, type FormatSpec } from "@underleaf/contracts/format-spec"
import type { FormatCheckRequest, FormatCheckResult, UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import { BUILTIN_FORMAT_SPECS, builtinFormatSpec } from "@underleaf/document-core/format-spec-builtin"
import { evaluateFormatSpec, type MeasuredLayout } from "@underleaf/document-core/format-spec"
import { RuntimeError, checkAbort } from "../errors"
import { countPdfPages } from "../render/print-pdf"

/**
 * Check a document against a format spec. The evaluator is pure; this wires
 * it to the runtime: capture the document, render it once through the normal
 * print path (the same `layout-overflow-*` measurements and page count a PDF
 * render reports) and hand the measurements over. If the render cannot run,
 * the rules that need it are reported as skipped.
 */

interface Deps {
  capture: UnderleafAgentRuntime["documents"]["capture"]
  render: UnderleafAgentRuntime["render"]
  jobs: UnderleafAgentRuntime["jobs"]
}

export function listFormatSpecs(): readonly { id: string; name: string; description?: string }[] {
  return BUILTIN_FORMAT_SPECS.map(({ id, name, description }) => ({ id, name, ...(description ? { description } : {}) }))
}

/** Validate a spec object (the CLI reads the file); the first problems are reported together. */
export function parseFormatSpec(value: unknown): FormatSpec {
  const parsed = FORMAT_SPEC_SCHEMA.safeParse(value)
  if (parsed.success) return parsed.data
  const issues = parsed.error.issues.slice(0, 5).map((issue) => `${issue.path.join(".") || "spec"}: ${issue.message}`).join("; ")
  throw new RuntimeError("INVALID_INPUT", `The format spec is not valid: ${issues}.`)
}

function resolveSpec(spec: string | FormatSpec): FormatSpec {
  if (typeof spec !== "string") return parseFormatSpec(spec)
  const found = builtinFormatSpec(spec)
  if (found) return found
  throw new RuntimeError("INVALID_INPUT", `Unknown format spec "${spec}". Built-in specs: ${BUILTIN_FORMAT_SPECS.map((item) => item.id).join(", ")}; or pass a spec file or object.`)
}

/** Render the document to PDF and read the page count and layout diagnostics. */
async function measure(deps: Deps, target: DocumentTarget, signal: AbortSignal | undefined): Promise<{ measured?: MeasuredLayout; skipReason?: string }> {
  try {
    const started = await deps.render.start({ target, format: "pdf" }, { signal, attached: true })
    const job = await deps.jobs.wait({ jobId: started.jobId }, signal)
    const artifact = job.artifacts[0]
    if (job.status !== "succeeded" || !artifact) {
      return { skipReason: `the render did not finish (${job.diagnostics[0]?.message ?? job.status})` }
    }
    const saved = await deps.jobs.artifact({ artifactId: artifact.id }, signal)
    if (!saved.path) return { skipReason: "the rendered PDF could not be read" }
    const pageCount = countPdfPages(new Uint8Array(await readFile(saved.path)))
    return { measured: { pageCount, diagnostics: job.diagnostics } }
  } catch (error) {
    checkAbort(signal)
    return { skipReason: `the render failed (${error instanceof Error ? error.message : String(error)})` }
  }
}

export async function checkAgainstSpec(deps: Deps, request: FormatCheckRequest, signal?: AbortSignal): Promise<FormatCheckResult> {
  const spec = resolveSpec(request.spec)
  const snapshot = await deps.capture(request.target, signal)
  const needsRender = spec.length?.maxPages !== undefined || spec.integrity?.noLayoutOverflow === true
  const measurement = needsRender && request.measure !== false ? await measure(deps, request.target, signal) : { skipReason: "rendering was turned off" }
  const { fontIdForStoredValue } = await import("@underleaf/document-export/fonts")
  const report = evaluateFormatSpec(
    { content: snapshot.document.content, publishing: snapshot.document.publishing },
    spec,
    { ...measurement, resolveFontId: (value) => fontIdForStoredValue(value) },
  )
  return {
    ...report,
    target: snapshot.target,
    revision: snapshot.revision,
    spec: { id: spec.id, name: spec.name },
    ...(measurement.measured ? { pageCount: measurement.measured.pageCount } : {}),
  }
}
