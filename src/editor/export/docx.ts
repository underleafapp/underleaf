import { resolveThemeTokens } from "@underleaf/document-core/theme"
import { resolveFontFamily } from "@underleaf/document-export/fonts"
import { printPageGeometry } from "@underleaf/document-export/page-geometry"
import type { UnderleafDocument } from "@underleaf/document-core/schema"
import { safeMediaUrl } from "@/lib/media-policy"
import type { DocxRequest, DocxResponse } from "./docx-worker"

async function packageWordFile(request: DocxRequest): Promise<Blob> {
  if (import.meta.env.MODE === "test") {
    const { packageDocx } = await import("./docx-worker")
    return packageDocx(request)
  }
  const worker = new Worker(new URL("./docx-worker.ts", import.meta.url), { type: "module" })
  try {
    return await new Promise<Blob>((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<DocxResponse>) => {
        if ("blob" in data) resolve(data.blob)
        else reject(new Error(data.error))
      }
      worker.onerror = (event) => reject(new Error(event.message || "The Word exporter could not start."))
      worker.onmessageerror = () => reject(new Error("The Word exporter could not return the file."))
      worker.postMessage(request)
    })
  } finally {
    worker.terminate()
  }
}

async function rasterize(url: string): Promise<string> {
  const source = new Image()
  source.src = url
  await source.decode()
  const canvas = document.createElement("canvas")
  const scale = Math.min(2, 1800 / Math.max(source.naturalWidth, source.naturalHeight))
  canvas.width = Math.max(1, Math.round(source.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(source.naturalHeight * scale))
  const context = canvas.getContext("2d")
  if (!context) throw new Error("Image rendering is unavailable.")
  context.drawImage(source, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL("image/png")
}

async function prepareFigures(parsed: Document): Promise<void> {
  // Static Underleaf figures use SVG. Embed raster copies for Word and Drive's importer.
  await Promise.all(Array.from(parsed.body.querySelectorAll("svg")).map(async (svg) => {
    const markup = new XMLSerializer().serializeToString(svg)
    const url = URL.createObjectURL(new Blob([markup], { type: "image/svg+xml" }))
    const label = svg.getAttribute("aria-label") || svg.querySelector("title")?.textContent || "Figure"
    try {
      const image = parsed.createElement("img")
      image.src = await rasterize(url)
      image.alt = label
      svg.replaceWith(image)
    } catch {
      svg.replaceWith(label)
    } finally {
      URL.revokeObjectURL(url)
    }
  }))
  // The converter doesn't handle WebP or all formats Chromium can decode.
  await Promise.all(Array.from(parsed.body.querySelectorAll("img")).map(async (image) => {
    const source = image.getAttribute("src") ?? ""
    if (/^data:image\/(?:png|jpe?g|gif);/i.test(source)) return
    if (/^data:image\//i.test(source)) {
      try {
        image.src = await rasterize(source)
        return
      } catch {
        // Preserve the image's description when a stored image can no longer be decoded.
      }
    }
    const caption = parsed.createElement("figcaption")
    const url = safeMediaUrl(source, "embed")
    if (url) {
      const link = parsed.createElement("a")
      link.href = url
      link.textContent = image.alt || url
      caption.append(link)
    } else {
      caption.textContent = image.alt || "Image unavailable"
    }
    const figure = image.closest("figure")
    if (figure) {
      image.remove()
      figure.prepend(caption)
    } else {
      const paragraph = parsed.createElement("p")
      paragraph.replaceChildren(...caption.childNodes)
      image.replaceWith(paragraph)
    }
  }))
}

export async function exportDocx(body: string, title: string, publishing?: UnderleafDocument["publishing"]): Promise<Blob> {
  const parsed = new DOMParser().parseFromString(body, "text/html")
  for (const math of parsed.body.querySelectorAll("math")) {
    math.replaceWith(math.querySelector('annotation[encoding="application/x-tex"]')?.textContent || math.textContent || "")
  }
  for (const pageBreak of parsed.body.querySelectorAll(".slate-pagebreak")) {
    const marker = parsed.createElement("div")
    marker.style.pageBreakAfter = "always"
    pageBreak.replaceWith(marker)
  }
  for (const code of parsed.body.querySelectorAll("pre > code")) {
    const pre = code.parentElement!
    const lines = Array.from(code.querySelectorAll(".slate-code_line"), (line) => line.textContent ?? "")
    const source = lines.length ? lines : code.textContent?.split("\n") ?? []
    pre.replaceWith(...source.map((line) => {
      const paragraph = parsed.createElement("p")
      paragraph.style.cssText = "font-family: 'Courier New'; font-size: 10pt; margin: 0"
      paragraph.textContent = line.replace(/ /g, "\u00a0") || "\u00a0"
      return paragraph
    }))
  }
  for (const frame of parsed.body.querySelectorAll("iframe")) {
    const url = safeMediaUrl(frame.getAttribute("src"), "embed")
    if (!url) { frame.remove(); continue }
    const link = parsed.createElement("a")
    link.href = url
    link.textContent = frame.title || url
    frame.replaceWith(link)
  }
  await prepareFigures(parsed)
  const { widthMm, heightMm, marginMm } = printPageGeometry(publishing)
  const margin = `${marginMm}mm`
  const { tokens } = resolveThemeTokens(publishing)
  return packageWordFile({
    body: parsed.body.innerHTML,
    options: {
      title,
      font: resolveFontFamily(tokens.bodyFont),
      pageSize: { width: `${widthMm}mm`, height: `${heightMm}mm` },
      margins: { left: margin, right: margin, top: margin, bottom: margin },
    },
  })
}
