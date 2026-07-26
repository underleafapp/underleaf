import { pdfjs } from "react-pdf"
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url"

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

export interface ExtractedPage {
  pageNumber: number
  text: string
}

export interface PdfExtractionResult {
  pages: ExtractedPage[]
  totalPages: number
  title: string
}

interface TextItemInfo {
  text: string
  height: number
  isBold: boolean
}

interface LineGroup {
  items: TextItemInfo[]
  y: number
}

const BOLD_FONT_PATTERN = /\b(Bold|Black|Heavy|Demi|Medium)\b/i

function isBoldFont(fontName: string): boolean {
  return BOLD_FONT_PATTERN.test(fontName)
}

function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

function groupIntoLines(
  items: { str: string; transform: number[]; height: number; fontName: string }[]
): LineGroup[] {
  const groups: LineGroup[] = []
  let lastY = -1
  let currentItems: TextItemInfo[] = []

  for (const item of items) {
    const y = Math.round(item.transform[5])
    const text = item.str

    if (lastY >= 0 && Math.abs(y - lastY) > 5) {
      if (currentItems.length > 0) {
        groups.push({ items: currentItems, y: lastY })
      }
      currentItems = [{ text, height: item.height, isBold: isBoldFont(item.fontName) }]
    } else {
      currentItems.push({ text, height: item.height, isBold: isBoldFont(item.fontName) })
    }
    lastY = y
  }
  if (currentItems.length > 0) {
    groups.push({ items: currentItems, y: lastY })
  }

  return groups
}

function classifyLines(groups: LineGroup[], medianHeight: number): string[] {
  const lines: string[] = []

  for (const group of groups) {
    const text = group.items.map((i) => i.text).join(" ").trim()
    if (!text) continue

    const maxHeight = Math.max(...group.items.map((i) => i.height))
    const anyBold = group.items.some((i) => i.isBold)

    const isLarge = maxHeight > medianHeight * 1.5
    const isBoldAndLarge = anyBold && maxHeight > medianHeight * 1.2

    if (isLarge || isBoldAndLarge) {
      lines.push(`## ${text}`)
    } else {
      lines.push(text)
    }
  }

  return lines
}

export async function extractTextFromPdf(file: File): Promise<PdfExtractionResult> {
  const arrayBuffer = await file.arrayBuffer()
  const pdf = await pdfjs.getDocument({ data: arrayBuffer }).promise

  const pages: ExtractedPage[] = []

  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i)
    const textContent = await page.getTextContent()

    const items = textContent.items as unknown as {
      str: string
      transform: number[]
      height: number
      fontName: string
    }[]

    const heights = items.map((item) => item.height).filter((h) => h > 0)
    const medianHeight = median(heights)

    const groups = groupIntoLines(items)
    const lines = classifyLines(groups, medianHeight)

    pages.push({
      pageNumber: i,
      text: lines.join("\n\n"),
    })
  }

  const title = file.name.replace(/\.pdf$/i, "")

  return { pages, totalPages: pdf.numPages, title }
}
