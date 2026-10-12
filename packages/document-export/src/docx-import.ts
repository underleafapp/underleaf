import mammoth from "mammoth"
import TurndownService from "turndown"
import { sanitizeImportText, type DocumentImportResult, type ImportItem, type ImportWarning } from "./import-model"

const MAX_DOCX_ITEMS = 2_000
const MAX_DOCX_TEXT = 20_000
const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

const turndownService = new TurndownService({
  headingStyle: "atx",
  codeBlockStyle: "fenced",
  emDelimiter: "*",
  bulletListMarker: "-",
})

turndownService.addRule("strikethrough", {
  filter: (node) => ["s", "del", "strike"].includes(node.nodeName.toLowerCase()),
  replacement: (content) => `~~${content}~~`,
})

turndownService.addRule("underline", {
  filter: "u",
  replacement: (content) => `<u>${content}</u>`,
})

export interface DocxExtractionOptions {
  signal?: AbortSignal
  onProgress?: (stage: "reading" | "converting" | "normalizing", progress: number) => void
  onWarning?: (message: string) => void
  createMammothInput?: (bytes: ArrayBuffer) => Parameters<typeof mammoth.convertToHtml>[0]
}

export type DocxImportResult = DocumentImportResult

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("Import cancelled", "AbortError")
}

function cleanText(value: string, max = MAX_DOCX_TEXT): string {
  return sanitizeImportText(value.replace(/\u00ad/g, ""), max).trim()
}

function dataUriToFile(dataUri: string, name: string): File | null {
  const match = dataUri.match(/^data:([^;,]+)(?:;[^,]*)?,([\s\S]*)$/i)
  if (!match) return null
  const [, type, encoded] = match
  try {
    const binary = atob(encoded)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    return new File([bytes], name, { type: type || "application/octet-stream" })
  } catch {
    return null
  }
}

function fileExtension(contentType: string): string {
  switch (contentType.toLowerCase()) {
    case "image/jpeg": return "jpg"
    case "image/gif": return "gif"
    case "image/webp": return "webp"
    case "image/svg+xml": return "svg"
    default: return "png"
  }
}

function isPageBreak(node: Element): boolean {
  const value = `${node.getAttribute("style") ?? ""} ${node.getAttribute("class") ?? ""}`.toLowerCase()
  return value.includes("page-break") || value.includes("pagebreak")
}

function isCaption(node: Element): boolean {
  const value = `${node.getAttribute("class") ?? ""} ${node.getAttribute("style") ?? ""}`.toLowerCase()
  return value.includes("caption") || value.includes("figure-caption")
}

function isFootnote(node: Element): boolean {
  return /(?:footnote|endnote)/i.test(node.id) || /(?:footnote|endnote)/i.test(node.className)
}

function markdownFor(node: Node): string {
  try {
    return turndownService.turndown(node instanceof Element ? node.outerHTML : node.textContent ?? "")
  } catch {
    return cleanText(node.textContent ?? "")
  }
}

function directImages(node: Element): HTMLImageElement[] {
  return Array.from(node.querySelectorAll("img"))
}

function makeWarning(code: string, message: string, severity: ImportWarning["severity"] = "warning"): ImportWarning {
  return { code, message, severity }
}

/** Convert Mammoth's semantic HTML into the shared reviewable import model. */
export async function extractDocx(
  file: File,
  options?: DocxExtractionOptions,
): Promise<DocxImportResult> {
  const started = performance.now()
  throwIfAborted(options?.signal)

  let arrayBuffer: ArrayBuffer
  try {
    options?.onProgress?.("reading", 0.1)
    arrayBuffer = await file.arrayBuffer()
    options?.onProgress?.("reading", 1)
  } catch (err) {
    throw new Error(`Failed to read file: ${err instanceof Error ? err.message : "Unknown error"}`)
  }

  throwIfAborted(options?.signal)
  let html = ""
  let messages: Array<{ type?: string; message?: string }> = []
  try {
    options?.onProgress?.("converting", 0.1)
    const convertImage = mammoth.images?.imgElement
      ? mammoth.images.imgElement(async (image) => ({
          src: `data:${image.contentType};base64,${await image.readAsBase64String()}`,
        }))
      : undefined
    const mammothInput = options?.createMammothInput?.(arrayBuffer) ?? { arrayBuffer }
    const result = await mammoth.convertToHtml(
      mammothInput,
      {
        includeDefaultStyleMap: true,
        externalFileAccess: false,
        styleMap: [
          "p[style-name='Title'] => h1:fresh",
          "p[style-name='Subtitle'] => h2:fresh",
          "p[style-name='Heading 1'] => h1:fresh",
          "p[style-name='Heading 2'] => h2:fresh",
          "p[style-name='Heading 3'] => h3:fresh",
          "p[style-name='Heading 4'] => h4:fresh",
          "p[style-name='Heading 5'] => h5:fresh",
          "p[style-name='Heading 6'] => h6:fresh",
        ],
        ...(convertImage ? { convertImage } : {}),
      },
    )
    html = result.value
    messages = (result as unknown as { messages?: Array<{ type?: string; message?: string }>; warnings?: string[] }).messages ?? []
    if (messages.length === 0) {
      messages = ((result as unknown as { warnings?: string[] }).warnings ?? []).map((message) => ({ type: "warning", message }))
    }
    options?.onProgress?.("converting", 1)
  } catch (err) {
    throw new Error(`Failed to convert DOCX: ${err instanceof Error ? err.message : "Unknown error"}`)
  }

  throwIfAborted(options?.signal)
  const warnings: ImportWarning[] = messages
    .filter((message) => message.message)
    .map((message) => makeWarning(
      message.type === "error" ? "docx-conversion-error" : "docx-conversion-warning",
      message.message!,
      message.type === "error" ? "error" : "warning",
    ))
  if (warnings.length > 0) options?.onWarning?.(`DOCX extraction warnings: ${warnings.map((warning) => warning.message).join(", ")}`)

  let document: Document
  try {
    document = new DOMParser().parseFromString(`<div data-docx-root="true">${html}</div>`, "text/html")
  } catch (err) {
    throw new Error(`Failed to parse converted DOCX: ${err instanceof Error ? err.message : "Unknown error"}`)
  }
  const root = document.querySelector("[data-docx-root]")
  if (!root) throw new Error("DOCX conversion produced no document body")

  const unsupportedMarkers: Array<[string, RegExp, string]> = [
    ["docx-tracked-changes", /<(?:ins|del)\b|tracked-change|track-change/i, "Tracked changes were flattened into the readable flow; review the result carefully."],
    ["docx-comments", /comment-reference|comment-range/i, "Comments and comment markers are not editable in the imported flow."],
    ["docx-textbox", /text-box|textbox|w:txbxcontent/i, "A Word text box was converted to flow content where possible."],
    ["docx-unsupported-field", /(?:field-code|instrtext|mergefield|pageref|seq\b)/i, "One or more Word fields could not be evaluated during import."],
  ]
  for (const [code, pattern, message] of unsupportedMarkers) {
    if (pattern.test(html)) warnings.push(makeWarning(code, message))
  }

  const items: ImportItem[] = []
  let assetIndex = 0
  let sequence = 0
  const emit = (item: ImportItem): void => {
    if (items.length >= MAX_DOCX_ITEMS) return
    items.push({ ...item, id: `docx-item-${sequence++}`, source: "docx", engine: "docx", page: 1 })
  }

  const emitImage = async (image: HTMLImageElement): Promise<void> => {
    const src = image.getAttribute("src") ?? ""
    const type = src.match(/^data:([^;,]+)/i)?.[1] ?? "image/png"
    const fileAsset = dataUriToFile(src, `embedded-image-${++assetIndex}.${fileExtension(type)}`)
    if (!fileAsset) {
      warnings.push(makeWarning("docx-image-invalid", "An embedded image could not be decoded."))
      return
    }
    emit({
      kind: "image",
      page: 1,
      confidence: "high",
      engine: "docx",
      x: 0,
      y: items.length,
      width: 0,
      height: 0,
      caption: cleanText(image.getAttribute("alt") ?? "", 500) || undefined,
      file: fileAsset,
      preview: URL.createObjectURL(fileAsset),
    })
  }

  const emitImages = async (node: Element): Promise<void> => {
    for (const image of directImages(node)) await emitImage(image)
  }

  const walk = async (node: Node): Promise<void> => {
    throwIfAborted(options?.signal)
    if (!(node instanceof Element)) return
    const tag = node.tagName.toLowerCase()

    if (tag === "img") {
      await emitImage(node as HTMLImageElement)
      return
    }
    if (tag === "br" && isPageBreak(node)) {
      emit({ kind: "pagebreak", page: 1, confidence: "high", engine: "docx" })
      return
    }
    if (/^h[1-6]$/.test(tag)) {
      const text = cleanText(node.textContent ?? "")
      if (text) emit({ kind: "heading", page: 1, confidence: "high", engine: "docx", level: Number(tag.slice(1)), text })
      return
    }
    if (tag === "hr") {
      emit({ kind: "hr", page: 1, confidence: "high", engine: "docx" })
      return
    }
    if (tag === "pre") {
      const code = sanitizeImportText(node.textContent ?? "")
      if (code.trim()) emit({ kind: "code", page: 1, confidence: "high", engine: "docx", code, language: "text" })
      return
    }
    if (tag === "blockquote") {
      const text = cleanText(markdownFor(node))
      if (text) emit({ kind: "blockquote", page: 1, confidence: "high", engine: "docx", text })
      return
    }
    if (isFootnote(node) && tag === "li") {
      const text = cleanText(markdownFor(node))
      if (text) emit({ kind: "footnote", page: 1, confidence: "medium", engine: "docx", text, label: node.id || undefined })
      return
    }
    if (tag === "ul" || tag === "ol") {
      const directItems = Array.from(node.children).filter((child) => child.tagName.toLowerCase() === "li")
      const listItems = directItems.map((child) => cleanText(markdownFor(child), 2_000)).filter(Boolean)
      if (listItems.length > 0) {
        emit({ kind: "list", page: 1, confidence: "high", engine: "docx", ordered: tag === "ol", items: listItems })
      }
      return
    }
    if (tag === "table") {
      const directRows = Array.from(node.querySelectorAll("tr")).filter((tr) => tr.closest("table") === node)
      const rows: string[][] = []
      for (const row of directRows) {
        const rowCells: string[] = []
        for (const cell of Array.from(row.children)) {
          for (const img of Array.from(cell.querySelectorAll("img"))) {
            await emitImage(img)
          }
          const cellClone = cell.cloneNode(true) as Element
          for (const img of Array.from(cellClone.querySelectorAll("img"))) {
            const alt = img.getAttribute("alt")?.trim()
            img.replaceWith(document.createTextNode(alt ? `[${alt}]` : ""))
          }
          rowCells.push(cleanText(markdownFor(cellClone), 500))
        }
        if (rowCells.some(Boolean)) {
          rows.push(rowCells)
        }
      }
      if (rows.length > 0) {
        const firstCells = Array.from(directRows[0]?.children ?? [])
        const hasHeader = firstCells.some((cell) => cell.tagName.toLowerCase() === "th")
        emit({
          kind: "table",
          page: 1,
          confidence: hasHeader ? "high" : "medium",
          engine: "docx",
          headers: hasHeader ? rows[0] : [],
          rows: hasHeader ? rows.slice(1) : rows,
        })
      }
      return
    }
    if (tag === "p" || tag === "div") {
      await emitImages(node)
      const textNode = node.cloneNode(true) as Element
      textNode.querySelectorAll("img").forEach((image) => image.remove())
      const pageBreaks = Array.from(textNode.querySelectorAll("br")).filter(isPageBreak)
      for (const pageBreak of pageBreaks) {
        pageBreak.remove()
        emit({ kind: "pagebreak", page: 1, confidence: "high", engine: "docx" })
      }
      const text = cleanText(markdownFor(textNode))
      if (text) {
        if (isCaption(node) && items[items.length - 1]?.kind === "image") {
          const previous = items[items.length - 1]
          if (previous.kind === "image" && !previous.caption) previous.caption = text.slice(0, 500)
          else emit({ kind: "paragraph", page: 1, confidence: "high", engine: "docx", text })
        } else {
          emit({ kind: "paragraph", page: 1, confidence: "high", engine: "docx", text })
        }
      }
      return
    }

    for (const child of Array.from(node.childNodes)) await walk(child)
  }

  options?.onProgress?.("normalizing", 0.1)
  for (const child of Array.from(root.childNodes)) await walk(child)
  options?.onProgress?.("normalizing", 1)

  if (items.length === 0 && root.textContent?.trim()) {
    emit({ kind: "paragraph", page: 1, confidence: "low", engine: "docx", text: cleanText(root.textContent) })
    warnings.push(makeWarning("docx-fallback-text", "The document structure was incomplete; readable text was imported as a paragraph."))
  }

  const title = file.name.replace(/\.docx$/i, "") || "Imported document"
  const imageCount = items.filter((item) => item.kind === "image").length
  const stats = {
    itemCount: items.length,
    pageCount: 1,
    nodeCount: items.length,
    imageCount,
    warningCount: warnings.length,
    durationMs: Math.round(performance.now() - started),
  }

  return {
    source: "docx",
    items,
    title,
    totalPages: 1,
    pages: [{ number: 1, engine: "docx", status: "docx", confidence: items.length > 0 ? "high" : "low" }],
    warnings,
    stats,
  }
}

export { DOCX_MIME }
