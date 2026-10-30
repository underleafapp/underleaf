import type { Value } from "platejs"
import type { CompileResult } from "@/lib/typst"
import { CompileError } from "@/lib/compile-errors"
import { plateToTypst } from "./serialize-document"
import { resolvePlateMedia } from "./media"
import type { TypstSerializeOptions } from "./types"
import { hasUploadingImages, useUploadStore } from "@/lib/upload-store"
import { useCompileStore } from "@/lib/compile-store"
import { compileInWorker, prepareDocumentInWorker, type WorkerAsset } from "./worker-client"
import type { AssetManifest } from "./types"
import { CONTENT_SCHEMA } from "@/editor/document/schema"
import { stripTransientEditorNodes } from "@/editor/document/document-persistence-utils"

/** Immutable compilation input shared by PDF, source preview, and validation. */
export interface DocumentArtifact {
  source: string
  sourceMap: ReturnType<typeof plateToTypst>["sourceMap"]
  diagnostics: ReturnType<typeof plateToTypst>["diagnostics"]
  images: Array<{ id: string; file: File }>
  assetManifest: AssetManifest
}

/** Backward-compatible name for callers being migrated to DocumentArtifact. */
export type PreparedPlateDocument = DocumentArtifact

// Plate content and metadata may change while media awaits network/Canvas.
// Copy JSON structure while retaining immutable binary handles.
function copyCompilationInput<T>(value: T, depth = 0): T {
  if (depth > 220) throw new CompileError("Document nesting is too deep", { kind: "validation" })
  if (typeof Blob !== "undefined" && value instanceof Blob) return value
  if (Array.isArray(value)) return value.map((item) => copyCompilationInput(item, depth + 1)) as T
  if (!value || typeof value !== "object") return value
  const copy = Object.fromEntries(Object.entries(value).map(([key, child]) => [key, copyCompilationInput(child, depth + 1)]))
  // Nested media IDs are optional in V2. Give the private compilation copy an
  // identity shared by the asset manifest and serializer, without editing Plate.
  if (depth > 1 && ["img", "mermaid", "drawing"].includes(copy.type) && !copy.id) copy.id = crypto.randomUUID()
  return copy as T
}

export async function buildDocumentArtifact(
  value: Value,
  options: TypstSerializeOptions = {},
  signal?: AbortSignal,
): Promise<DocumentArtifact> {
  if (signal?.aborted) throw new DOMException("Compilation aborted", "AbortError")
  value = copyCompilationInput(stripTransientEditorNodes(value))
  options = copyCompilationInput(options)
  if (hasUploadingImages(useUploadStore.getState().uploads)) {
    throw new CompileError("Uploads are still in progress", {
      kind: "validation",
      details: "Wait for image uploads to finish before compiling or exporting this document.",
      diagnostics: [{
        severity: "error",
        message: "Wait for image uploads to finish before compiling or exporting this document.",
      }],
    })
  }
  const { assetManifest, images } = await resolvePlateMedia(value, options.publishing, signal)
  if (signal?.aborted) throw new DOMException("Compilation aborted", "AbortError")
  const blockingDiagnostics = assetManifest.diagnostics.filter((diagnostic) => diagnostic.severity === "error")
  if (blockingDiagnostics.length > 0) {
    throw new CompileError("Media preparation failed", {
      kind: "validation",
      diagnostics: assetManifest.diagnostics,
      details: blockingDiagnostics.map((diagnostic) => diagnostic.message).join("\n"),
    })
  }
  const workerAssets: WorkerAsset[] = Array.from(assetManifest.byNodeId, ([nodeId, asset]) => ({
    nodeId,
    id: asset.id,
    ext: asset.ext,
  }))
  let serialized: ReturnType<typeof plateToTypst>
  try {
    // Validation and the potentially large Plate → Typst traversal happen in
    // the isolated worker. The media pass remains on the UI side because it
    // may need fetch, Canvas, and Mermaid DOM APIs.
    serialized = await prepareDocumentInWorker(value, options, workerAssets, signal)
  } catch (error) {
    // Keep export usable in non-browser environments and older embedded
    // runtimes where Worker is unavailable. Browser/editor builds use the
    // worker path above.
    if (!(error instanceof Error) || error.message !== "Worker unavailable") throw error
    const canonical = CONTENT_SCHEMA.safeParse(value)
    if (!canonical.success) {
      const issue = canonical.error.issues[0]
      throw new CompileError("Document content does not match the canonical V2 schema", {
        kind: "validation",
        diagnostics: [{
          severity: "error",
          phase: "validation",
          blockId: typeof issue?.path[0] === "number" && Array.isArray(value)
            ? (value[issue.path[0]] as { id?: unknown } | undefined)?.id as string | undefined
            : undefined,
          message: issue?.message ?? "Invalid document content",
        }],
        details: issue?.path.join(".") ?? "content",
      })
    }
    serialized = plateToTypst(canonical.data as Value, { ...options, assets: assetManifest.byNodeId })
  }
  // Academic-profile notes are guidance for agents; the web editor supports every block type.
  const serializerDiagnostics = serialized.diagnostics.filter((diagnostic) => diagnostic.code !== "academic-avoid")
  return { ...serialized, diagnostics: [...assetManifest.diagnostics, ...serializerDiagnostics], images, assetManifest }
}

/** @deprecated Use buildDocumentArtifact. */
export const preparePlateDocument = buildDocumentArtifact

function mergeSerializerDiagnostics<T extends { diagnostics: import("@/lib/compile-errors").TypstDiagnostic[] }>(
  result: T,
  diagnostics: T["diagnostics"],
): T {
  return diagnostics.length > 0 ? { ...result, diagnostics: [...diagnostics, ...result.diagnostics] } : result
}

let activeCompilations = 0
let latestCompilation = 0

function userFacingCompileError(error: unknown): string {
  if (!(error instanceof CompileError)) return "Compilation failed. Please try again."
  switch (error.kind) {
    case "validation":
      return "This document could not be compiled. Check the highlighted blocks."
    case "timeout":
      return "Compilation timed out. Try simplifying the document and try again."
    case "engine":
      return "The PDF engine is unavailable. Try again in a moment."
    case "no-output":
      return "Compilation produced no PDF output. Try again."
    case "typst":
      return "Compilation failed. Check the diagnostics for details."
    default:
      return "Compilation failed. Please try again."
  }
}

async function withCompileState(compile: () => Promise<CompileResult>): Promise<CompileResult> {
  const store = useCompileStore.getState()
  const compilation = ++latestCompilation
  activeCompilations += 1
  store.setIsCompiling(true)
  try {
    const merged = await compile()
    if (compilation === latestCompilation) {
      store.setError(null)
      store.setCompileDiagnostics(merged.diagnostics)
      store.setCompileElapsedMs(merged.elapsedMs)
    }
    return merged
  } catch (error) {
    if (compilation === latestCompilation && (!(error instanceof Error) || error.name !== "AbortError")) {
      store.setError(userFacingCompileError(error))
      store.setCompileDiagnostics(error instanceof CompileError ? error.diagnostics : [])
    }
    throw error
  } finally {
    activeCompilations -= 1
    store.setIsCompiling(activeCompilations > 0)
  }
}

async function compileArtifact(prepared: PreparedPlateDocument, signal?: AbortSignal): Promise<CompileResult> {
  const result = await compileInWorker(prepared.source, prepared.images, prepared.sourceMap, signal)
  return mergeSerializerDiagnostics(result, prepared.diagnostics)
}

export function compilePreparedPlateToPdf(prepared: PreparedPlateDocument, signal?: AbortSignal): Promise<CompileResult> {
  return withCompileState(() => compileArtifact(prepared, signal))
}

export async function compilePlateToPdf(
  value: Value,
  options: TypstSerializeOptions = {},
  signal?: AbortSignal,
): Promise<CompileResult> {
  return withCompileState(async () => {
    const prepared = await buildDocumentArtifact(value, options, signal)
    return compileArtifact(prepared, signal)
  })
}

export { plateToTypst } from "./serialize-document"
