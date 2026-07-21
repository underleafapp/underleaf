import type { Block } from "@/types/block"
import { renderTemplate, type PdfOptions } from "./templates/render"
import { compileToPdf, warmTypst, CompileError } from "./typst"
import { blocksToDocxBlob } from "./export-docx"
import { validateBlocks } from "./validation"

export type { PdfOptions }

export const defaultPdfOptions: PdfOptions = {
  pageNumbers: true,
  pageNumberStart: 1,
  pageNumberOffset: 0,
  header: true,
  footer: true,
  syntaxHighlighting: true,
  figureLabels: true,
  figureLabelPrefix: "Figure",
  tableLabels: true,
  tableLabelPrefix: "Table",
  codeLabels: true,
  codeLabelPrefix: "Listing",
  mathLabels: true,
  mathLabelPrefix: "Equation",
  enforceMandatory: false,
  showSourceTab: false,
  showAgentTab: true,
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
  const validation = validateBlocks(blocks, pdfOptions?.enforceMandatory ?? false)
  if (!validation.valid) {
    const errorMessages = Object.entries(validation.errors)
      .map(([id, msg]) => `${id}: ${msg}`)
      .join("; ")
    throw new CompileError(`Block validation failed: ${errorMessages}`)
  }

  let imgCounter = 1
  function process(b: Block): { id: string; type: string; data: Record<string, unknown> } {
    if (b.type === "group") {
      const g = b.data as any
      return {
        id: b.id,
        type: b.type,
        data: { ...sanitizeData(b), blocks: (g.blocks || []).filter((cb: any) => !cb.disabled).map(process) }
      }
    }
    if (b.type === "image") {
      const imgData = b.data as any
      if (imgData.file) {
        const ext = imgData.file.name.split(".").pop() || "png"
        return { id: b.id, type: b.type, data: { ...sanitizeData(b), _imageId: `image${imgCounter++}`, _ext: ext } }
      }
      return { id: b.id, type: b.type, data: { ...sanitizeData(b), _imageId: undefined } }
    }
    if (b.type === "barchart") {
      return { id: b.id, type: b.type, data: sanitizeData(b) }
    }
    return { id: b.id, type: b.type, data: sanitizeData(b) }
  }
  const sanitized = blocks.filter(b => !b.disabled).map(process)
  return renderTemplate(title, sanitized, pdfOptions)
}

export async function submitCompile(
  title: string,
  blocks: Block[],
  pdfOptions?: PdfOptions,
  signal?: AbortSignal
): Promise<Uint8Array> {
  const validation = validateBlocks(blocks, pdfOptions?.enforceMandatory ?? false)
  if (!validation.valid) {
    const errorMessages = Object.entries(validation.errors)
      .map(([id, msg]) => `${id}: ${msg}`)
      .join("; ")
    throw new CompileError(`Block validation failed: ${errorMessages}`)
  }

  const images: Array<{ id: string; file: File }> = []

  async function process(b: Block): Promise<{ id: string; type: string; data: Record<string, unknown> }> {
    if (b.type === "image") {
      const imgData = b.data as any
      if (imgData.file) {
        const imgId = crypto.randomUUID()
        images.push({ id: imgId, file: imgData.file })
        return { id: b.id, type: b.type, data: { ...sanitizeData(b), _imageId: imgId, _ext: imgData.file.name.split(".").pop() || "png" } }
      }
      return { id: b.id, type: b.type, data: { ...sanitizeData(b), _imageId: undefined } }
    }
    if (b.type === "barchart") {
      return { id: b.id, type: b.type, data: sanitizeData(b) }
    }
    if (b.type === "group") {
      const g = b.data as any
      return {
        id: b.id,
        type: b.type,
        data: { ...sanitizeData(b), blocks: await Promise.all((g.blocks || []).filter((cb: any) => !cb.disabled).map(process)) }
      }
    }
    return { id: b.id, type: b.type, data: sanitizeData(b) }
  }

  const sanitized = await Promise.all(blocks.filter(b => !b.disabled).map(process))

  const typstSource = renderTemplate(title, sanitized, pdfOptions)
  const pdfBytes = await compileToPdf(typstSource, images, signal)

  return pdfBytes
}

export async function submitDocxExport(
  title: string,
  blocks: Block[],
  pdfOptions?: PdfOptions,
): Promise<Blob> {
  const images: Array<{ id: string; file: File }> = []

  async function sanitize(b: Block): Promise<{ id: string; type: string; data: Record<string, unknown> }> {
    if (b.type === "image") {
      const imgData = b.data as any
      if (imgData.file) {
        const imgId = crypto.randomUUID()
        images.push({ id: imgId, file: imgData.file })
        return { id: b.id, type: b.type, data: { ...sanitizeData(b), _imageId: imgId, _ext: imgData.file.name.split(".").pop() || "png" } }
      }
      return { id: b.id, type: b.type, data: { ...sanitizeData(b), _imageId: undefined } }
    }
    if (b.type === "group") {
      const g = b.data as any
      return {
        id: b.id,
        type: b.type,
        data: { ...sanitizeData(b), blocks: await Promise.all((g.blocks || []).filter((cb: any) => !cb.disabled).map(sanitize)) },
      }
    }
    return { id: b.id, type: b.type, data: sanitizeData(b) }
  }

  const sanitized = await Promise.all(blocks.filter(b => !b.disabled).map(sanitize))

  return blocksToDocxBlob(title, sanitized, images, pdfOptions)
}

export { warmTypst }
