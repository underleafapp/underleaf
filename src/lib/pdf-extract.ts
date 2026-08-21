import { withPdfDocument } from "@/lib/pdfjs-setup"
import type { ImportItem } from "@/lib/import-model"
import { buildLines } from "@/lib/pdf-import/line-model"
import { classifyPage } from "@/lib/pdf-import/classify"
import { textContentToFragments } from "@/lib/pdf-import/text-layer"

export interface ExtractedPage {
  pageNumber: number
  text: string
}

export interface PdfExtractionResult {
  pages: ExtractedPage[]
  totalPages: number
  title: string
}

function itemToText(item: ImportItem): string {
  switch (item.kind) {
    case "heading": return `${"#".repeat(Math.max(1, Math.min(6, item.level)))} ${item.text}`
    case "paragraph": return item.text
    case "list": return item.items.map((value, index) => `${item.ordered ? `${index + 1}.` : "-"} ${value}`).join("\n")
    case "code": return `\`\`\` ${item.language ?? ""}\n${item.code}\n\`\`\``
    case "math": return item.display ? `$$${item.expression}$$` : `$${item.expression}$`
    case "table": return [
      ...(item.headers.length > 0 ? [item.headers] : []),
      ...item.rows,
    ].map((row) => `| ${row.join(" | ")} |`).join("\n")
    case "blockquote": return item.text.split("\n").map((line) => `> ${line}`).join("\n")
    case "footnote": return item.text
    case "hr": return "---"
    case "pagebreak": return ""
    case "image": return item.caption ? `[Figure: ${item.caption}]` : "[Figure]"
  }
}

/**
 * Extract readable text using the same normalized PDF.js text layer as the
 * structured editor importer. This keeps chat attachments and PDF imports
 * consistent while intentionally avoiding figure rasterization or AI OCR.
 */
export async function extractTextFromPdf(file: File): Promise<PdfExtractionResult> {
  const arrayBuffer = await file.arrayBuffer()
  return withPdfDocument({ data: arrayBuffer }, async (pdf) => {
    const pages: ExtractedPage[] = []

    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i)
      const viewport = page.getViewport({ scale: 1 })
      const textContent = await page.getTextContent()
      const fragments = textContentToFragments(
        textContent.items as Parameters<typeof textContentToFragments>[0],
        viewport.transform,
        textContent.styles,
      )
      const items = classifyPage(buildLines(fragments), i)
      pages.push({
        pageNumber: i,
        text: items.map(itemToText).filter(Boolean).join("\n\n"),
      })
    }

    return {
      pages,
      totalPages: pdf.numPages,
      title: file.name.replace(/\.pdf$/i, ""),
    }
  })
}
