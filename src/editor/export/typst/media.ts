import type { Value } from "platejs"
import { containsForeignObject, mermaidSvgToFile, renderMermaid, svgToPngBlob } from "@/lib/mermaid"
import { drawingSvgToFile, hasEraseStrokes, rasterizeDrawingToPng, renderDrawingSvg } from "@/lib/drawing"
import { applyImageCrop, compressImage, getTargetWidth, qualityFromLevel } from "@/lib/image-compression"
import { getContentArea, type PdfOptions } from "@/lib/templates/render"
import { logger } from "@/lib/client-logger"

export interface ResolvedTypstMedia {
  id: string
  file: File
  ext: string
}

async function resolveImageFile(node: Record<string, unknown>): Promise<File | null> {
  if (node.file instanceof File) return node.file
  const url = typeof node.url === "string" ? node.url : typeof node.imageUrl === "string" ? node.imageUrl : ""
  if (!url) return null
  if (url.startsWith("data:")) {
    const match = url.match(/^data:([^;,]+)?(?:;base64)?,(.*)$/s)
    if (!match) return null
    const mimeType = match[1] || "application/octet-stream"
    try {
      const bytes = match[0].includes(";base64,")
        ? Uint8Array.from(atob(match[2]), (char) => char.charCodeAt(0))
        : new TextEncoder().encode(decodeURIComponent(match[2]))
      const ext = mimeType.split("/")[1] || "bin"
      return new File([bytes], `image.${ext}`, { type: mimeType })
    } catch {
      return null
    }
  }
  if (url.startsWith("blob:") || url.startsWith("http://") || url.startsWith("https://") || url.startsWith("/")) {
    try {
      const res = await fetch(url)
      if (!res.ok) return null
      const blob = await res.blob()
      const ext = blob.type.split("/")[1] || "png"
      return new File([blob], `image.${ext}`, { type: blob.type })
    } catch {
      return null
    }
  }
  return null
}

export async function resolvePlateMedia(
  value: Value,
  pdfOptions?: Partial<PdfOptions>,
): Promise<{ processedValue: Value; images: Array<{ id: string; file: File }> }> {
  const images: Array<{ id: string; file: File }> = []
  let imgCounter = 1

  async function processNode(node: unknown): Promise<unknown> {
    if (!node || typeof node !== "object") return node
    const el = { ...(node as Record<string, unknown>) }

    if (el.type === "img" || el.type === "image") {
      let file = await resolveImageFile(el)
      if (file) {
        if (el.crop && typeof (el.crop as any).x === "number") {
          try {
            const cropped = await applyImageCrop(file, el.crop as any)
            if (cropped !== file) file = cropped
          } catch (e) {
            logger.warn(`[typst-media] crop failed: ${e instanceof Error ? e.message : String(e)}`)
          }
        }

        if (pdfOptions?.imageCompression?.enabled) {
          const comp = pdfOptions.imageCompression
          const contentArea = getContentArea(pdfOptions)
          const level = comp.level ?? 70
          const quality = qualityFromLevel(level, file.size)
          try {
            const pct = parseFloat(String(el.width || "100").replace("%", ""))
            const targetWidth = getTargetWidth(
              Number.isFinite(pct) && pct > 0 ? pct : 100,
              (el.naturalWidth as number) || 1200,
              contentArea.width,
            )
            const compressed = await compressImage(file, { maxWidth: targetWidth, quality })
            if (compressed.size < file.size) file = compressed
          } catch {
            // Keep original
          }
        }

        const id = `img_${imgCounter++}_${crypto.randomUUID().slice(0, 8)}`
        const ext = file.name.split(".").pop() || "png"
        images.push({ id, file })
        el._imageId = id
        el._ext = ext
      }
    } else if (el.type === "mermaid") {
      const source = typeof el.source === "string" ? el.source.trim() : ""
      if (source) {
        try {
          const rendered = await renderMermaid(source, el.theme as any)
          let file: File
          let ext = "svg"
          if (containsForeignObject(rendered.svg)) {
            try {
              const pngBlob = await svgToPngBlob(rendered.svg, { whiteBackground: false })
              file = new File([pngBlob], "diagram.png", { type: "image/png" })
              ext = "png"
            } catch {
              file = mermaidSvgToFile(rendered.svg)
            }
          } else {
            file = mermaidSvgToFile(rendered.svg)
          }
          const id = `mermaid_${imgCounter++}_${crypto.randomUUID().slice(0, 8)}`
          images.push({ id, file })
          el._imageId = id
          el._ext = ext
        } catch (e) {
          logger.warn(`[typst-media] mermaid render error: ${e instanceof Error ? e.message : String(e)}`)
        }
      }
    } else if (el.type === "drawing") {
      const strokes = el.strokes
      if (Array.isArray(strokes) && strokes.length > 0) {
        try {
          let file: File
          let ext = "svg"
          if (hasEraseStrokes(strokes)) {
            file = await rasterizeDrawingToPng(strokes)
            ext = "png"
          } else {
            const rendered = renderDrawingSvg(strokes)
            file = drawingSvgToFile(rendered.svg)
          }
          const id = `drawing_${imgCounter++}_${crypto.randomUUID().slice(0, 8)}`
          images.push({ id, file })
          el._imageId = id
          el._ext = ext
        } catch (e) {
          logger.warn(`[typst-media] drawing render error: ${e instanceof Error ? e.message : String(e)}`)
        }
      }
    }

    if (Array.isArray(el.children)) {
      el.children = await Promise.all(el.children.map(processNode))
    }

    return el
  }

  const processedValue = (await Promise.all(value.map(processNode))) as Value
  return { processedValue, images }
}
