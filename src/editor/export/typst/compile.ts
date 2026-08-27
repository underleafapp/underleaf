import type { Value } from "platejs"
import { compileToPdf, type CompileResult } from "@/lib/typst"
import { plateToTypst } from "./serialize-document"
import { resolvePlateMedia } from "./media"
import type { TypstSerializeOptions } from "./types"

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
  const { processedValue, images } = await resolvePlateMedia(value, options.publishing as any, signal)
  if (signal?.aborted) throw new DOMException("Compilation aborted", "AbortError")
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
