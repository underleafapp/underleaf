import type { Block } from "@/types/block"
import { renderTemplate, type PdfOptions } from "./templates/render"
import { compileToPdf, warmTypst } from "./typst"

export type { PdfOptions }

export const defaultPdfOptions: PdfOptions = {
  pageNumbers: true,
  headerFooter: true,
  pageNumberOffset: 0,
  syntaxHighlighting: true,
  figureLabels: true,
  figureLabelPrefix: "Figure",
}

function sanitizeData(block: Block): Record<string, unknown> {
  const { file, preview, ...rest } = block.data as any
  if (block.type === "image") {
    return { ...rest, caption: rest.caption || "", width: rest.width || "100%" }
  }
  return rest
}

export async function submitCompile(title: string, blocks: Block[], pdfOptions?: PdfOptions): Promise<Uint8Array> {
  const images: Array<{ id: string; file: File }> = []

  const sanitized = blocks.map((b) => {
    if (b.type === "image") {
      const imgData = b.data as any
      if (imgData.file) {
        const imgId = crypto.randomUUID()
        images.push({ id: imgId, file: imgData.file })
        return { id: b.id, type: b.type, data: { ...sanitizeData(b), _imageId: imgId, _ext: imgData.file.name.split(".").pop() || "png" } }
      }
      return { id: b.id, type: b.type, data: { ...sanitizeData(b), _imageId: undefined } }
    }
    return { id: b.id, type: b.type, data: sanitizeData(b) }
  })

  const typstSource = renderTemplate("btech", title, sanitized, pdfOptions)
  const pdfBytes = await compileToPdf(typstSource, images)

  return pdfBytes
}

export { warmTypst }
