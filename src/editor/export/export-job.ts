import type { Value } from "platejs"
import type { UnderleafDocument } from "@underleaf/document-core/schema"

export type ExportJobFormat = "markdown" | "underleaf" | "html" | "text" | "docx"

export interface ExportJobRequest {
  format: ExportJobFormat
  title: string
  value?: Value
  publishing?: UnderleafDocument["publishing"]
  variables?: UnderleafDocument["variables"]
  id?: string
  createdAt?: string
  markdownText?: string
}

export interface ExportJobResult {
  blob: Blob
  filename: string
}

export function exportStem(title: string): string {
  return title.trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, "_")
    .replace(/\s+/g, " ")
    .replace(/^\.+|\.+$/g, "")
    .slice(0, 120) || "document"
}

function documentContent(value?: Value): Value {
  if (!value) throw new Error("Document content is unavailable")
  return value
}

function textFile(content: string, filename: string, type: string): ExportJobResult {
  return { blob: new Blob([content], { type }), filename }
}

export async function createExportJob(request: ExportJobRequest): Promise<ExportJobResult> {
  const stem = exportStem(request.title)
  switch (request.format) {
    case "markdown": {
      const markdown = request.markdownText ?? await exportMarkdown(documentContent(request.value), request.publishing)
      return textFile(markdown, `${stem}.md`, "text/markdown")
    }
    case "text": {
      const { fragmentToText } = await import("@/editor/clipboard-out")
      const { exportFrontMatter, resolveExportValue } = await import("./editable-html")
      const value = resolveExportValue(documentContent(request.value), request.publishing, request.variables)
      const front = exportFrontMatter(request.title, request.publishing)
      const parsed = new DOMParser().parseFromString(front.replace(/<\/(?:div|p|h1)>/g, "$&\n"), "text/html")
      const prefix = parsed.body.textContent?.split("\n").map((line) => line.trim()).filter(Boolean).join("\n")
      const content = [prefix, fragmentToText(value)].filter(Boolean).join("\n\n")
      return textFile(content, `${stem}.txt`, "text/plain;charset=utf-8")
    }
    case "html": {
      const { embedExportImages } = await import("./export-images")
      const { embedDocumentFonts } = await import("./export-fonts")
      const { exportFrontParts, resolveExportValue } = await import("./editable-html")
      const { plateToHtml, wrapHtmlDocument } = await import("./html")
      const resolved = resolveExportValue(documentContent(request.value), request.publishing, request.variables)
      const [embeddedValue, fontCss] = await Promise.all([
        embedExportImages(resolved),
        embedDocumentFonts(resolved, request.publishing),
      ])
      const front = exportFrontParts(request.title, request.publishing)
      const body = await plateToHtml(embeddedValue, { includeNodeMetadata: false, publishing: request.publishing })
      const html = wrapHtmlDocument(body, {
        title: request.title,
        publishing: request.publishing,
        frontHtml: front.html,
        hasCover: front.hasCover,
        hasFrontMatter: front.hasFrontMatter,
        author: front.author,
        description: front.description,
        fontCss,
      })
      return textFile(html, `${stem}.html`, "text/html;charset=utf-8")
    }
    case "docx": {
      const { embedExportImages } = await import("./export-images")
      const { editableHtml, resolveExportValue } = await import("./editable-html")
      const value = resolveExportValue(documentContent(request.value), request.publishing, request.variables)
      const body = await editableHtml(request.title, await embedExportImages(value), request.publishing)
      const { exportDocx } = await import("./docx")
      return { blob: await exportDocx(body, request.title, request.publishing), filename: `${stem}.docx` }
    }
    case "underleaf": {
      const doc: UnderleafDocument = {
        version: 2,
        schemaRevision: 2,
        id: request.id || crypto.randomUUID(),
        title: request.title,
        content: documentContent(request.value) as UnderleafDocument["content"],
        variables: request.variables ?? [],
        publishing: request.publishing ?? {},
        createdAt: request.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }
      return {
        blob: new Blob([JSON.stringify(doc, null, 2)], { type: "application/json" }),
        filename: `${stem}.underleaf`,
      }
    }
  }
}

async function exportMarkdown(value: Value, publishing: ExportJobRequest["publishing"]): Promise<string> {
  const { serializeMarkdown } = await import("@/lib/markdown-parse")
  const { embedExportImages } = await import("./export-images")
  return serializeMarkdown(await embedExportImages(value), publishing ?? {})
}
