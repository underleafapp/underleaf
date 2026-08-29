import type { Value } from "platejs"
import { compileToPdf, CompileError, type CompileResult } from "@/lib/typst"
import { plateToTypst } from "./serialize-document"
import { resolvePlateMedia } from "./media"
import type { TypstSerializeOptions } from "./types"
import { hasUploadingImages, useUploadStore } from "@/lib/upload-store"

export interface PreparedPlateDocument {
  source: string
  sourceMap: ReturnType<typeof plateToTypst>["sourceMap"]
  images: Array<{ id: string; file: File }>
}

export async function preparePlateDocument(
  value: Value,
  options: TypstSerializeOptions = {},
  signal?: AbortSignal,
): Promise<PreparedPlateDocument> {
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
  const { processedValue, images, diagnostics } = await resolvePlateMedia(value, options.publishing as any, signal)
  if (signal?.aborted) throw new DOMException("Compilation aborted", "AbortError")
  if (diagnostics.length > 0) {
    throw new CompileError("Media preparation failed", {
      kind: "validation",
      diagnostics,
      details: diagnostics.map((diagnostic) => diagnostic.message).join("\n"),
    })
  }
  const { source, sourceMap } = plateToTypst(processedValue, options)
  return { source, sourceMap, images }
}

export async function compilePreparedPlateToPdf(
  prepared: PreparedPlateDocument,
  signal?: AbortSignal,
): Promise<CompileResult> {
  return compileToPdf(prepared.source, prepared.images, signal, prepared.sourceMap)
}

export async function compilePlateToPdf(
  value: Value,
  options: TypstSerializeOptions = {},
  signal?: AbortSignal,
): Promise<CompileResult> {
  const prepared = await preparePlateDocument(value, options, signal)
  return compilePreparedPlateToPdf(prepared, signal)
}

export { plateToTypst } from "./serialize-document"
