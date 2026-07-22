import { pdfjs } from "react-pdf"

export interface ExtractedPage {
  pageNumber: number
  text: string
}

export interface PdfExtractionResult {
  pages: ExtractedPage[]
  totalPages: number
  title: string
}

export async function extractTextFromPdf(file: File): Promise<PdfExtractionResult> {
  const arrayBuffer = await file.arrayBuffer()
  const pdf = await pdfjs.getDocument({ data: arrayBuffer }).promise

  const pages: ExtractedPage[] = []

  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i)
    const textContent = await page.getTextContent()

    const items = textContent.items as unknown as { str: string; transform: number[] }[]
    const lines: string[] = []
    let lastY = -1
    let currentLine = ""

    for (const item of items) {
      const y = Math.round(item.transform[5])
      const text = item.str

      if (lastY >= 0 && Math.abs(y - lastY) > 5) {
        if (currentLine.trim()) {
          lines.push(currentLine.trim())
        }
        currentLine = text
      } else {
        currentLine += (currentLine ? " " : "") + text
      }
      lastY = y
    }
    if (currentLine.trim()) {
      lines.push(currentLine.trim())
    }

    pages.push({
      pageNumber: i,
      text: lines.join("\n\n"),
    })
  }

  const title = file.name.replace(/\.pdf$/i, "")

  return { pages, totalPages: pdf.numPages, title }
}
