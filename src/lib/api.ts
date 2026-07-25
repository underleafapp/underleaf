import type { Block } from "@/types/block"
import { renderTemplate, type PdfOptions } from "./templates/render"
import { compileToPdf, warmTypst, CompileError, type CompileResult } from "./typst"
import { blocksToDocxBlob } from "./export-docx"
import { validateBlocks } from "./validation"

export type { PdfOptions }

export const defaultPdfOptions: PdfOptions = {
  pageNumbers: true,
  pageNumberStart: 1,
  pageNumberOffset: 0,
  header: false,
  footer: true,
  syntaxHighlighting: true,
  lineNumbers: true,
  figureLabels: true,
  figureLabelPrefix: "Figure",
  tableLabels: true,
  tableLabelPrefix: "Table",

  mathLabels: true,
  mathLabelPrefix: "Equation",
  enforceMandatory: false,
  showSourceTab: false,
  showAgentTab: true,
  pinchToResize: false,
  accentColor: "",
  margin: "normal",
  paperSize: "a4",

  fontFamily: "",
  fontSize: 0,
  lineSpacing: 0,
  justify: false,
  headingNumbering: "1.1",
  figureNumbering: "1.1",
  tableNumbering: "1.1",
  mathNumbering: "1.1",
  pdfBookmarks: true,
  pdfTitle: "",
  pdfAuthor: "",
  pdfKeywords: "",
}

function sanitizeData(block: Block): Record<string, unknown> {
  const { file, preview, ...rest } = block.data as any
  if (block.type === "image") {
    return { ...rest, caption: rest.caption || "", width: rest.width || "100%" }
  }
  return rest
}

function processBlock(b: Block): { id: string; type: string; data: Record<string, unknown> } {
  const base: any = { id: b.id, type: b.type, data: sanitizeData(b) }
  if (b.appearance) base.appearance = b.appearance
  return base
}

function addAppearance(result: { id: string; type: string; data: Record<string, unknown> }, block: Block) {
  if (block.appearance) (result as any).appearance = block.appearance
  return result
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
    let result: any
    if (b.type === "image") {
      const imgData = b.data as any
      if (imgData.file && typeof imgData.file.name === "string") {
        const ext = imgData.file.name.split(".").pop() || "png"
        result = { id: b.id, type: b.type, data: { ...sanitizeData(b), _imageId: `image${imgCounter++}`, _ext: ext } }
      } else {
        result = { id: b.id, type: b.type, data: { ...sanitizeData(b), _imageId: undefined } }
      }
    } else if (b.type === "barchart") {
      result = { id: b.id, type: b.type, data: sanitizeData(b) }
    } else {
      result = { id: b.id, type: b.type, data: sanitizeData(b) }
    }
    return addAppearance(result, b)
  }
  const sanitized = blocks.filter(b => !b.disabled).map(process)
  return renderTemplate(title, sanitized, pdfOptions)
}

export async function submitCompile(
  title: string,
  blocks: Block[],
  pdfOptions?: PdfOptions,
  signal?: AbortSignal
): Promise<CompileResult> {
  const validation = validateBlocks(blocks, pdfOptions?.enforceMandatory ?? false)
  if (!validation.valid) {
    const errorMessages = Object.entries(validation.errors)
      .map(([id, msg]) => `${id}: ${msg}`)
      .join("; ")
    throw new CompileError(`Block validation failed: ${errorMessages}`)
  }

  const images: Array<{ id: string; file: File }> = []

  async function process(b: Block): Promise<{ id: string; type: string; data: Record<string, unknown> }> {
    let result: any
    if (b.type === "image") {
      const imgData = b.data as any
      if (imgData.file && typeof imgData.file.name === "string") {
        const imgId = crypto.randomUUID()
        images.push({ id: imgId, file: imgData.file })
        result = { id: b.id, type: b.type, data: { ...sanitizeData(b), _imageId: imgId, _ext: imgData.file.name.split(".").pop() || "png" } }
      } else {
        result = { id: b.id, type: b.type, data: { ...sanitizeData(b), _imageId: undefined } }
      }
    } else if (b.type === "barchart") {
      result = { id: b.id, type: b.type, data: sanitizeData(b) }
    } else {
      result = { id: b.id, type: b.type, data: sanitizeData(b) }
    }
    return addAppearance(result, b)
  }

  const sanitized = await Promise.all(blocks.filter(b => !b.disabled).map(process))

  const typstSource = renderTemplate(title, sanitized, pdfOptions)
  return await compileToPdf(typstSource, images, signal)
}

export async function submitDocxExport(
  title: string,
  blocks: Block[],
  pdfOptions?: PdfOptions,
): Promise<Blob> {
  const images: Array<{ id: string; file: File }> = []

  async function sanitize(b: Block): Promise<{ id: string; type: string; data: Record<string, unknown> }> {
    let result: any
    if (b.type === "image") {
      const imgData = b.data as any
      if (imgData.file && typeof imgData.file.name === "string") {
        const imgId = crypto.randomUUID()
        images.push({ id: imgId, file: imgData.file })
        result = { id: b.id, type: b.type, data: { ...sanitizeData(b), _imageId: imgId, _ext: imgData.file.name.split(".").pop() || "png" } }
      } else {
        result = { id: b.id, type: b.type, data: { ...sanitizeData(b), _imageId: undefined } }
      }
    } else {
      result = { id: b.id, type: b.type, data: sanitizeData(b) }
    }
    return addAppearance(result, b)
  }

  const sanitized = await Promise.all(blocks.filter(b => !b.disabled).map(sanitize))

  return blocksToDocxBlob(title, sanitized, images, pdfOptions)
}

export { warmTypst }
