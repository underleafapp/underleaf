import type { Value } from "platejs"
import { compileToPdf, type CompileResult } from "@/lib/typst"
import { plateToTypst } from "./serialize-document"
import { resolvePlateMedia } from "./media"
import type { TypstSerializeOptions } from "./types"

export async function compilePlateToPdf(
  value: Value,
  options: TypstSerializeOptions = {},
  signal?: AbortSignal,
): Promise<CompileResult> {
  const { processedValue, images } = await resolvePlateMedia(value, options.publishing as any)
  const { source, sourceMap } = plateToTypst(processedValue, options)
  return compileToPdf(source, images, signal, sourceMap)
}

export { plateToTypst } from "./serialize-document"
