import type { Block } from "@/types/block"
import { renderTemplate, type PdfOptions } from "./templates/render"
import { compileToPdf, warmTypst } from "./typst"

export type { PdfOptions }

export const defaultPdfOptions: PdfOptions = {
  pageNumbers: true,
  headerFooter: true,
  pageNumberOffset: 0,
  syntaxHighlighting: true,
}

function sanitizeData(block: Block): Record<string, unknown> {
  const { file, preview, ...rest } = block.data as any
  if (block.type === "image") {
    return { filename: preview ? "uploaded-image" : undefined, caption: rest.caption || "" }
  }
  return rest
}

export async function submitCompile(title: string, blocks: Block[], pdfOptions?: PdfOptions): Promise<Uint8Array> {
  const sanitized = blocks.map((b) => ({
    id: b.id,
    type: b.type,
    data: sanitizeData(b),
  }))

  const typstSource = renderTemplate("btech", title, sanitized, pdfOptions)
  const pdfBytes = await compileToPdf(typstSource)

  return pdfBytes
}

export { warmTypst }
