import type { Value } from "platejs"
import type { CompileResult } from "@/lib/typst"
import { CompileError } from "@/lib/compile-errors"
import { plateToTypst } from "./serialize-document"
import { resolvePlateMedia } from "./media"
import type { TypstSerializeOptions } from "./types"
import { hasUploadingImages, useUploadStore } from "@/lib/upload-store"
import { compileInWorker } from "./worker-client"
import type { AssetManifest } from "./types"
import { CONTENT_SCHEMA } from "@/editor/document/schema"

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

export async function buildDocumentArtifact(
  value: Value,
  options: TypstSerializeOptions = {},
  signal?: AbortSignal,
): Promise<DocumentArtifact> {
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
  const canonicalValue = canonical.data as Value
  const { assetManifest, images } = await resolvePlateMedia(canonicalValue, options.publishing as any, signal)
  if (signal?.aborted) throw new DOMException("Compilation aborted", "AbortError")
  const blockingDiagnostics = assetManifest.diagnostics.filter((diagnostic) => diagnostic.severity === "error")
  if (blockingDiagnostics.length > 0) {
    throw new CompileError("Media preparation failed", {
      kind: "validation",
      diagnostics: assetManifest.diagnostics,
      details: blockingDiagnostics.map((diagnostic) => diagnostic.message).join("\n"),
    })
  }
  const { source, sourceMap, diagnostics: serializerDiagnostics } = plateToTypst(canonicalValue, { ...options, assets: assetManifest.byNodeId })
  return { source, sourceMap, diagnostics: [...assetManifest.diagnostics, ...serializerDiagnostics], images, assetManifest }
}

/** @deprecated Use buildDocumentArtifact. */
export const preparePlateDocument = buildDocumentArtifact

function mergeSerializerDiagnostics<T extends { diagnostics: import("@/lib/compile-errors").TypstDiagnostic[] }>(
  result: T,
  diagnostics: T["diagnostics"],
): T {
  return diagnostics.length > 0 ? { ...result, diagnostics: [...diagnostics, ...result.diagnostics] } : result
}

export async function compilePreparedPlateToPdf(
  prepared: PreparedPlateDocument,
  signal?: AbortSignal,
): Promise<CompileResult> {
  const result = await compileInWorker(prepared.source, prepared.images, prepared.sourceMap, signal)
  return mergeSerializerDiagnostics(result, prepared.diagnostics)
}

export async function compilePlateToPdf(
  value: Value,
  options: TypstSerializeOptions = {},
  signal?: AbortSignal,
): Promise<CompileResult> {
  const prepared = await buildDocumentArtifact(value, options, signal)
  return compilePreparedPlateToPdf(prepared, signal)
}

export { plateToTypst } from "./serialize-document"
