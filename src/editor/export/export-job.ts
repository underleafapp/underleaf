import type { Value } from "platejs"
import type { UnderleafDocument } from "@/editor/document/schema"
import { plateToDocxBlob } from "./docx"
import { htmlFontCss } from "./html-fonts"
import { wrapHtmlDocument } from "./html"

export type ExportJobFormat = "pdf" | "docx" | "markdown" | "html" | "typst" | "underleaf"

export interface ExportJobRequest {
  format: ExportJobFormat
  title: string
  value?: Value
  publishing?: UnderleafDocument["publishing"]
  variables?: UnderleafDocument["variables"]
  id?: string
  createdAt?: string
  pdfBytes?: Uint8Array
  docxOrientation?: "portrait" | "landscape"
  typstText?: string
  markdownText?: string
  htmlText?: string
}

export interface ExportJobResult {
  blob: Blob
  filename: string
}

function exportStem(title: string): string {
  return title.trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, "_")
    .replace(/\s+/g, "_")
    .replace(/^\.+|\.+$/g, "")
    .slice(0, 120) || "document"
}

/**
 * Format adapters for non-React callers. The dialog supplies already-previewed
 * text/PDF bytes where available, so downloading never changes serialization
 * output or repeats expensive work.
 */
export async function createExportJob(request: ExportJobRequest): Promise<ExportJobResult> {
  const stem = exportStem(request.title)
  switch (request.format) {
    case "pdf": {
      if (!request.pdfBytes?.length) throw new Error("PDF preview is not ready")
      return { blob: new Blob([new Uint8Array(request.pdfBytes)], { type: "application/pdf" }), filename: `${stem}.pdf` }
    }
    case "docx": {
      if (!request.value) throw new Error("Document content is unavailable")
      const blob = await plateToDocxBlob(request.value, {
        title: request.title,
        orientation: request.docxOrientation ?? "portrait",
        fontFamily: request.publishing?.fontFamily,
        margin: request.publishing?.margin,
        variables: request.variables,
      })
      return { blob, filename: `${stem}.docx` }
    }
    case "typst":
      if (request.typstText === undefined) throw new Error("Typst source is not ready")
      return { blob: new Blob([request.typstText], { type: "text/plain;charset=utf-8" }), filename: `${stem}.typ` }
    case "markdown":
      if (request.markdownText === undefined) throw new Error("Markdown source is not ready")
      return { blob: new Blob([request.markdownText], { type: "text/markdown" }), filename: `${stem}.md` }
    case "html": {
      if (request.htmlText === undefined) throw new Error("HTML source is not ready")
      const body = wrapHtmlDocument(request.htmlText, {
        title: request.title,
        fontFamily: request.publishing?.fontFamily,
        fontCss: await htmlFontCss(request.value, request.publishing?.fontFamily),
      })
      return { blob: new Blob([body], { type: "text/html;charset=utf-8" }), filename: `${stem}.html` }
    }
    case "underleaf": {
      if (!request.value) throw new Error("Document content is unavailable")
      const doc: UnderleafDocument = {
        version: 2,
        schemaRevision: 2,
        id: request.id || crypto.randomUUID(),
        title: request.title,
        content: request.value as UnderleafDocument["content"],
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
