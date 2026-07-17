import type { Block } from "@/types/block"
import { renderTemplate, type PdfOptions } from "./templates/render"
import { compileToPdf, warmTypst } from "./typst"

export type { PdfOptions }

export const defaultPdfOptions: PdfOptions = {
  pageNumbers: true,
  pageNumberStart: 1,
  header: true,
  footer: true,
  syntaxHighlighting: true,
  figureLabels: true,
  figureLabelPrefix: "Figure",
  tableLabels: true,
  tableLabelPrefix: "Table",
  codeLabels: true,
  codeLabelPrefix: "Listing",
  enforceMandatory: false,
  accentColor: "",
  margin: "normal",
  paperSize: "a4",
}

function sanitizeData(block: Block): Record<string, unknown> {
  const { file, preview, ...rest } = block.data as any
  if (block.type === "image") {
    return { ...rest, caption: rest.caption || "", width: rest.width || "100%" }
  }
  return rest
}

export function getTypstSource(title: string, blocks: Block[], pdfOptions?: PdfOptions): string {
  let imgCounter = 1
  let mermaidCounter = 1
  let chartCounter = 1
  const sanitized = blocks.map((b) => {
    if (b.type === "image") {
      const imgData = b.data as any
      if (imgData.file) {
        const ext = imgData.file.name.split(".").pop() || "png"
        return {
          id: b.id,
          type: b.type,
          data: { ...sanitizeData(b), _imageId: `image${imgCounter++}`, _ext: ext }
        }
      }
      return { id: b.id, type: b.type, data: { ...sanitizeData(b), _imageId: undefined } }
    }
    if (b.type === "mermaid") {
      const mermaidData = b.data as any
      if (mermaidData.svg) {
        return {
          id: b.id,
          type: b.type,
          data: { ...sanitizeData(b), _imageId: `mermaid${mermaidCounter++}` }
        }
      }
      return { id: b.id, type: b.type, data: { ...sanitizeData(b), _imageId: undefined } }
    }
    if (b.type === "chart") {
      const chartData = b.data as any
      if (chartData.chartImage) {
        return {
          id: b.id,
          type: b.type,
          data: { ...sanitizeData(b), _imageId: `chart${chartCounter++}` }
        }
      }
      return { id: b.id, type: b.type, data: { ...sanitizeData(b), _imageId: undefined } }
    }
    return { id: b.id, type: b.type, data: sanitizeData(b) }
  })
  return renderTemplate(title, sanitized, pdfOptions)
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
    if (b.type === "mermaid") {
      const mermaidData = b.data as any
      if (mermaidData.svg) {
        const imgId = crypto.randomUUID()
        const svgFile = new File([mermaidData.svg], "diagram.svg", { type: "image/svg+xml" })
        images.push({ id: imgId, file: svgFile })
        return { id: b.id, type: b.type, data: { ...sanitizeData(b), _imageId: imgId } }
      }
      return { id: b.id, type: b.type, data: { ...sanitizeData(b), _imageId: undefined } }
    }
    if (b.type === "chart") {
      const chartData = b.data as any
      if (chartData.chartImage) {
        const imgId = crypto.randomUUID()
        const base64 = chartData.chartImage.replace(/^data:image\/png;base64,/, "")
        const byteChars = atob(base64)
        const byteArr = new Uint8Array(byteChars.length)
        for (let i = 0; i < byteChars.length; i++) {
          byteArr[i] = byteChars.charCodeAt(i)
        }
        const pngFile = new File([byteArr], "chart.png", { type: "image/png" })
        images.push({ id: imgId, file: pngFile })
        return { id: b.id, type: b.type, data: { ...sanitizeData(b), _imageId: imgId } }
      }
      return { id: b.id, type: b.type, data: { ...sanitizeData(b), _imageId: undefined } }
    }
    return { id: b.id, type: b.type, data: sanitizeData(b) }
  })

  const typstSource = renderTemplate(title, sanitized, pdfOptions)
  const pdfBytes = await compileToPdf(typstSource, images)

  return pdfBytes
}

export { warmTypst }
