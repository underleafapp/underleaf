import type { Value } from "platejs"

import { markdownToPlateValue } from "@/editor/export/markdown"
import { plateToTypst } from "@/editor/export/typst/serialize-document"
import { compileWithRealTypst, pdfHasMagic, type RealCompileOutcome } from "@/test/typst-wasm-server"
import type { TypstSerializeOptions } from "@/editor/export/typst/types"

export interface MarkdownCompileResult {
  markdown: string
  value: Value
  source: string
  sourceMap: ReturnType<typeof plateToTypst>["sourceMap"]
  outcome: RealCompileOutcome
}

/** Run the complete Markdown → Plate → Typst → real WASM pipeline. */
export async function compileMarkdown(
  markdown: string,
  options: TypstSerializeOptions = {},
  images?: Array<{ path: string; data: Uint8Array }>,
): Promise<MarkdownCompileResult> {
  const value = markdownToPlateValue(markdown)
  const { source, sourceMap } = plateToTypst(value, options)
  const outcome = await compileWithRealTypst(source, images)
  return { markdown, value, source, sourceMap, outcome }
}

export function assertSuccessfulMarkdownCompile(result: MarkdownCompileResult): void {
  const diagnostics = JSON.stringify(result.outcome.diagnostics, null, 2)
  if (result.outcome.hasError) {
    throw new Error(`Markdown compilation failed.\nMarkdown:\n${result.markdown}\nTypst:\n${result.source}\nDiagnostics:\n${diagnostics}`)
  }
  if (!pdfHasMagic(result.outcome.pdf)) {
    throw new Error(`Markdown compilation returned no PDF.\nMarkdown:\n${result.markdown}\nDiagnostics:\n${diagnostics}`)
  }
}
