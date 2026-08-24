import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  Tab,
  Table,
  TableRow,
  TableCell,
  ImageRun,
  Header,
  Footer,
  PageBreak,
  TableOfContents,
  AlignmentType,
  BorderStyle,
  ShadingType,
  WidthType,
  HeadingLevel,
  ExternalHyperlink,
  PageNumber,
  convertInchesToTwip,
  TabStopType,
} from "docx"
import type { BlockType } from "@/types/block"
import type { DocxRendererMap } from "./templates/renderer"
import { marked, type Token, type Tokens } from "marked"
import { type PdfOptions } from "./templates/render"

function twipInches(inches: number): number {
  return convertInchesToTwip(inches)
}

function ptToHalfPt(pt: number): number {
  return Math.round(pt * 2)
}

const BODY_FONT = "Calibri"
const CODE_FONT = "Consolas"
const BODY_SIZE = ptToHalfPt(11)
const HEADING_SIZES: Record<number, number> = {
  1: ptToHalfPt(20),
  2: ptToHalfPt(16),
  3: ptToHalfPt(14),
  4: ptToHalfPt(12),
  5: ptToHalfPt(11),
  6: ptToHalfPt(10),
}

const PAGE_CONTENT_WIDTH_TWIPS = twipInches(6.27)

function getMarginTwips(margin?: string, customMargins?: { top?: string; bottom?: string; left?: string; right?: string }) {
  if (customMargins) {
    const parseCm = (s?: string) => s ? Math.round(parseFloat(s) / 2.54 * 1440) : twipInches(0.8)
    return { top: parseCm(customMargins.top), bottom: parseCm(customMargins.bottom), left: parseCm(customMargins.left), right: parseCm(customMargins.right) }
  }
  switch (margin) {
    case "compact": return { top: twipInches(0.6), bottom: twipInches(0.6), left: twipInches(0.7), right: twipInches(0.7) }
    case "wide": return { top: twipInches(1), bottom: twipInches(1), left: twipInches(1.25), right: twipInches(1.25) }
    default: return { top: twipInches(0.8), bottom: twipInches(0.8), left: twipInches(0.9), right: twipInches(0.9) }
  }
}

const PAPER_SIZES: Record<string, { width: number; height: number }> = {
  "us-letter": { width: twipInches(8.5), height: twipInches(11) },
  a4: { width: twipInches(8.27), height: twipInches(11.69) },
  legal: { width: twipInches(8.5), height: twipInches(14) },
  a3: { width: twipInches(11.69), height: twipInches(16.54) },
  a5: { width: twipInches(5.83), height: twipInches(8.27) },
  b5: { width: twipInches(7.05), height: twipInches(10.04) },
}

function getPageSize(paperSize?: string) {
  return PAPER_SIZES[paperSize || "a4"] || PAPER_SIZES.a4
}

let labelCounters = { figure: 0, table: 0, code: 0, math: 0 }

function resetLabelCounters() {
  labelCounters = { figure: 0, table: 0, code: 0, math: 0 }
}

function labelParagraph(
  prefix: string,
  counter: number,
  caption: string,
): Paragraph {
  return new Paragraph({
    children: [new TextRun({ text: `${prefix} ${counter}: ${caption}`, font: BODY_FONT, size: ptToHalfPt(9.5), italics: true, color: "666666" })],
    spacing: { after: 120 },
    alignment: AlignmentType.CENTER,
  })
}

function renderInlineTokens(tokens: Token[], mathPlaceholders?: string[]): (TextRun | ExternalHyperlink)[] {
  const result: (TextRun | ExternalHyperlink)[] = []
  let mi = 0
  for (const token of tokens) {
    const items = renderInlineToken(token, mathPlaceholders, mi)
    result.push(...items.items)
    mi = items.mathIndex
  }
  return result
}

function renderInlineToken(
  token: Token,
  mathPlaceholders?: string[],
  mathIndex = 0,
): { items: (TextRun | ExternalHyperlink)[]; mathIndex: number } {
  switch (token.type) {
    case "text": {
      const t = token as Tokens.Text
      if (t.tokens && t.tokens.length > 0) return renderInlineTokensWithIndex(t.tokens, mathPlaceholders, mathIndex)
      return { items: [new TextRun({ text: t.text, font: BODY_FONT, size: BODY_SIZE })], mathIndex }
    }
    case "strong": {
      const result = renderInlineTokensWithIndex((token as Tokens.Strong).tokens, mathPlaceholders, mathIndex)
      return {
        items: result.items.map((item) => {
          if (item instanceof TextRun) return new TextRun({ ...item, bold: true })
          return item
        }),
        mathIndex: result.mathIndex,
      }
    }
    case "em": {
      const result = renderInlineTokensWithIndex((token as Tokens.Em).tokens, mathPlaceholders, mathIndex)
      return {
        items: result.items.map((item) => {
          if (item instanceof TextRun) return new TextRun({ ...item, italics: true })
          return item
        }),
        mathIndex: result.mathIndex,
      }
    }
    case "codespan": {
      const text = (token as Tokens.Codespan).text
      return { items: [new TextRun({ text, font: CODE_FONT, size: ptToHalfPt(9.5), shading: { type: ShadingType.CLEAR, color: "F0F0F0", fill: "F0F0F0" } })], mathIndex }
    }
    case "link": {
      const link = token as Tokens.Link
      const result = renderInlineTokensWithIndex(link.tokens, mathPlaceholders, mathIndex)
      const runs = result.items.filter((c): c is TextRun => c instanceof TextRun)
      if (runs.length === 0) return { items: [], mathIndex: result.mathIndex }
      return { items: [new ExternalHyperlink({ children: runs, link: link.href })], mathIndex: result.mathIndex }
    }
    case "del": {
      const result = renderInlineTokensWithIndex((token as Tokens.Del).tokens, mathPlaceholders, mathIndex)
      return {
        items: result.items.map((item) => {
          if (item instanceof TextRun) return new TextRun({ ...item, strike: true })
          return item
        }),
        mathIndex: result.mathIndex,
      }
    }
    case "image": {
      return { items: [], mathIndex }
    }
    default: {
      const raw = (token as any).text || (token as any).raw || ""
      return { items: [new TextRun({ text: raw, font: BODY_FONT, size: BODY_SIZE })], mathIndex }
    }
  }
}

function renderInlineTokensWithIndex(
  tokens: Token[],
  mathPlaceholders?: string[],
  mathIndex = 0,
): { items: (TextRun | ExternalHyperlink)[]; mathIndex: number } {
  const items: (TextRun | ExternalHyperlink)[] = []
  let mi = mathIndex
  for (const token of tokens) {
    const result = renderInlineToken(token, mathPlaceholders, mi)
    items.push(...result.items)
    mi = result.mathIndex
  }
  return { items, mathIndex: mi }
}

function renderBlockTokens(tokens: Token[], mathPlaceholders?: string[]): Paragraph[] {
  const paragraphs: Paragraph[] = []
  for (const token of tokens) {
    const items = renderBlockToken(token, mathPlaceholders)
    paragraphs.push(...items)
  }
  return paragraphs
}

function renderBlockToken(token: Token, mathPlaceholders?: string[]): Paragraph[] {
  switch (token.type) {
    case "paragraph": {
      const result = renderInlineTokensWithIndex((token as Tokens.Paragraph).tokens, mathPlaceholders)
      if (result.items.length === 0) return []
      return [new Paragraph({ children: result.items, spacing: { after: 120 } })]
    }
    case "heading": {
      const heading = token as Tokens.Heading
      const result = renderInlineTokensWithIndex(heading.tokens, mathPlaceholders)
      const depth = Math.min(heading.depth, 4)
      const headingLevels = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4]
      return [new Paragraph({
        children: result.items,
        heading: headingLevels[depth - 1],
        spacing: { before: 240, after: 120 },
      })]
    }
    case "code": {
      const code = token as Tokens.Code
      return [new Paragraph({
        children: [new TextRun({ text: code.text, font: CODE_FONT, size: ptToHalfPt(9.5) })],
        spacing: { before: 80, after: 80 },
        indent: { left: twipInches(0.25) },
        shading: { type: ShadingType.CLEAR, color: "F5F5F5", fill: "F5F5F5" },
        border: {
          top: { style: BorderStyle.SINGLE, size: 1, color: "DDDDDD" },
          bottom: { style: BorderStyle.SINGLE, size: 1, color: "DDDDDD" },
          left: { style: BorderStyle.SINGLE, size: 1, color: "DDDDDD" },
          right: { style: BorderStyle.SINGLE, size: 1, color: "DDDDDD" },
        },
      })]
    }
    case "list": {
      const list = token as Tokens.List
      const result: Paragraph[] = []
      for (let i = 0; i < list.items.length; i++) {
        const item = list.items[i]
        const textResult = item.tokens ? renderInlineTokensWithIndex(item.tokens, mathPlaceholders) : { items: [new TextRun({ text: item.text, font: BODY_FONT, size: BODY_SIZE })], mathIndex: 0 }
        if (list.ordered) {
          result.push(new Paragraph({
            children: textResult.items,
            numbering: { reference: "ordered-list", level: 0 },
            spacing: { after: 60 },
          }))
        } else {
          result.push(new Paragraph({
            children: textResult.items,
            bullet: { level: 0 },
            spacing: { after: 60 },
          }))
        }
      }
      return result
    }
    case "blockquote": {
      const bq = token as Tokens.Blockquote
      const content = bq.tokens.flatMap((t) => renderBlockToken(t, mathPlaceholders))
      return content.map(p => new Paragraph({
        ...p,
        indent: { left: twipInches(0.3) },
        spacing: { before: 80, after: 80 },
      }))
    }
    case "hr": {
      return [new Paragraph({
        thematicBreak: true,
        spacing: { before: 120, after: 120 },
      })]
    }
    case "space": {
      return []
    }
    default:
      return []
  }
}

function parseMarkdownToParagraphs(md: string): Paragraph[] {
  if (!md || !md.trim()) return []
  const tokens = marked.lexer(md)
  return renderBlockTokens(tokens)
}

function processInlineMarkdown(md: string): (TextRun | ExternalHyperlink)[] {
  if (!md || !md.trim()) return [new TextRun({ text: md || "", font: BODY_FONT, size: BODY_SIZE })]
  const tokens = marked.lexer(md)
  const allTokens: Token[] = []
  for (const t of tokens) {
    if (t.type === "paragraph") {
      allTokens.push(...(t as Tokens.Paragraph).tokens)
    } else if (t.type === "space") {
      // skip
    } else {
      allTokens.push(t)
    }
  }
  return renderInlineTokens(allTokens)
}

function renderCoverCentered(data: any, accentColor?: string): Paragraph[] {
  const paragraphs: Paragraph[] = []
  const title = data.title || "Untitled"
  paragraphs.push(new Paragraph({ children: [new TextRun({ text: title, font: BODY_FONT, size: ptToHalfPt(26), bold: true, color: accentColor })], alignment: AlignmentType.CENTER, spacing: { after: 200 } }))
  if (data.author) paragraphs.push(new Paragraph({ children: [new TextRun({ text: data.author, font: BODY_FONT, size: ptToHalfPt(14) })], alignment: AlignmentType.CENTER, spacing: { after: 80 } }))
  if (data.subject) paragraphs.push(new Paragraph({ children: [new TextRun({ text: data.subject, font: BODY_FONT, size: ptToHalfPt(12) })], alignment: AlignmentType.CENTER, spacing: { after: 80 } }))
  if (data.college) paragraphs.push(new Paragraph({ children: [new TextRun({ text: data.college, font: BODY_FONT, size: ptToHalfPt(12) })], alignment: AlignmentType.CENTER, spacing: { after: 80 } }))
  paragraphs.push(new Paragraph({ children: [new TextRun({ text: data.date || new Date().toLocaleDateString(), font: BODY_FONT, size: ptToHalfPt(11) })], alignment: AlignmentType.CENTER, spacing: { after: 80 } }))
  if (data.registrationNumber) paragraphs.push(new Paragraph({ children: [new TextRun({ text: `Reg. No: ${data.registrationNumber}`, font: BODY_FONT, size: ptToHalfPt(11) })], alignment: AlignmentType.CENTER, spacing: { after: 80 } }))
  if (data.lines && Array.isArray(data.lines)) {
    for (const line of data.lines) {
      if (line.label && line.value) {
        paragraphs.push(new Paragraph({ children: [new TextRun({ text: `${line.label}: ${line.value}`, font: BODY_FONT, size: ptToHalfPt(11) })], alignment: AlignmentType.CENTER, spacing: { after: 40 } }))
      }
    }
  }
  return paragraphs
}

function renderCoverMinimal(data: any, accentColor?: string): Paragraph[] {
  const paragraphs: Paragraph[] = []
  const title = data.title || "Untitled"
  paragraphs.push(new Paragraph({ children: [new TextRun({ text: title, font: BODY_FONT, size: ptToHalfPt(36), bold: true, color: accentColor })], spacing: { before: twipInches(2), after: 120 } }))
  if (data.subject) paragraphs.push(new Paragraph({ children: [new TextRun({ text: data.subject, font: BODY_FONT, size: ptToHalfPt(14), color: "888888" })], spacing: { after: 200 } }))
  paragraphs.push(new Paragraph({ thematicBreak: true, spacing: { after: 120 }, border: accentColor ? { bottom: { style: BorderStyle.SINGLE, size: 6, color: accentColor, space: 1 } } : undefined }))
  const authorParts = [data.author, data.college, data.registrationNumber].filter(Boolean)
  if (authorParts.length > 0) paragraphs.push(new Paragraph({ children: [new TextRun({ text: authorParts.join(" — "), font: BODY_FONT, size: ptToHalfPt(11) })], spacing: { after: 40 } }))
  if (data.lines && Array.isArray(data.lines)) {
    for (const line of data.lines) {
      if (line.label && line.value) {
        paragraphs.push(new Paragraph({ children: [new TextRun({ text: `${line.label}: ${line.value}`, font: BODY_FONT, size: ptToHalfPt(11) })], spacing: { after: 40 } }))
      }
    }
  }
  paragraphs.push(new Paragraph({ children: [new TextRun({ text: data.date || new Date().toLocaleDateString(), font: BODY_FONT, size: ptToHalfPt(10), color: "888888" })], spacing: { after: 120 } }))
  return paragraphs
}

function renderCoverAcademic(data: any, accentColor?: string): Paragraph[] {
  const paragraphs: Paragraph[] = []
  const title = data.title || "Untitled"
  if (data.college) paragraphs.push(new Paragraph({ children: [new TextRun({ text: data.college, font: BODY_FONT, size: ptToHalfPt(14), bold: true, color: accentColor })], alignment: AlignmentType.CENTER, spacing: { after: 200 } }))
  paragraphs.push(new Paragraph({ children: [new TextRun({ text: title, font: BODY_FONT, size: ptToHalfPt(28), bold: true, color: accentColor })], alignment: AlignmentType.CENTER, spacing: { after: 80 } }))
  if (data.subject) paragraphs.push(new Paragraph({ children: [new TextRun({ text: data.subject, font: BODY_FONT, size: ptToHalfPt(13) })], alignment: AlignmentType.CENTER, spacing: { after: 200 } }))
  if (data.author) paragraphs.push(new Paragraph({ children: [new TextRun({ text: data.author, font: BODY_FONT, size: ptToHalfPt(12) })], alignment: AlignmentType.CENTER, spacing: { after: 40 } }))
  if (data.registrationNumber) paragraphs.push(new Paragraph({ children: [new TextRun({ text: data.registrationNumber, font: BODY_FONT, size: ptToHalfPt(11), color: "888888" })], alignment: AlignmentType.CENTER, spacing: { after: 40 } }))
  if (data.lines && Array.isArray(data.lines)) {
    for (const line of data.lines) {
      if (line.label && line.value) {
        paragraphs.push(new Paragraph({ children: [new TextRun({ text: `${line.label}: ${line.value}`, font: BODY_FONT, size: ptToHalfPt(11) })], alignment: AlignmentType.CENTER, spacing: { after: 40 } }))
      }
    }
  }
  paragraphs.push(new Paragraph({ children: [new TextRun({ text: data.date || new Date().toLocaleDateString(), font: BODY_FONT, size: ptToHalfPt(10), color: "888888" })], alignment: AlignmentType.CENTER, spacing: { after: 120 } }))
  return paragraphs
}

function renderCoverBlock(data: any, options?: Partial<PdfOptions>): Paragraph[] {
  const variant = (data.variant || "centered") as string
  const accentColor = options?.accentColor || "4f46e5"
  switch (variant) {
    case "minimal":
      return renderCoverMinimal(data, accentColor)
    case "academic":
      return renderCoverAcademic(data, accentColor)
    default:
      return renderCoverCentered(data, accentColor)
  }
}

const HEADING_LEVELS = [
  HeadingLevel.HEADING_1,
  HeadingLevel.HEADING_2,
  HeadingLevel.HEADING_3,
  HeadingLevel.HEADING_4,
  HeadingLevel.HEADING_5,
  HeadingLevel.HEADING_6,
]

function renderHeadingBlock(data: any, options?: Partial<PdfOptions>): Paragraph[] {
  const paragraphs: Paragraph[] = []
  const variant = (data.variant || "plain") as string
  const text = data.text || ""
  const level = data.level || 1

  if (text) {
    if (variant === "decorative") {
      paragraphs.push(new Paragraph({
        children: [
          new TextRun({ text: "▎", font: BODY_FONT, size: ptToHalfPt(14), color: data.accentColor || options?.accentColor || "4f46e5" }),
          new TextRun({ text: ` ${text}`, font: BODY_FONT, size: ptToHalfPt(14), bold: true }),
        ],
        spacing: { before: 240, after: 120 },
      }))
    } else {
      paragraphs.push(new Paragraph({
        children: [new TextRun({ text, font: BODY_FONT, size: HEADING_SIZES[level] || HEADING_SIZES[1], bold: true })],
        heading: HEADING_LEVELS[level - 1] || HeadingLevel.HEADING_1,
        spacing: { before: 240, after: 120 },
      }))
    }
  }
  return paragraphs
}

function renderParagraphBlock(data: any): Paragraph[] {
  const content = data.content || ""
  if (!content) return []
  return parseMarkdownToParagraphs(content)
}

function renderSectionBlock(data: any, options?: Partial<PdfOptions>): Paragraph[] {
  const paragraphs: Paragraph[] = []
  const variant = (data.variant || "plain") as string
  const heading = data.heading || ""
  const content = data.content || ""
  const level = data.level || 1

  if (heading) {
    if (variant === "decorative") {
      paragraphs.push(new Paragraph({
        children: [
          new TextRun({ text: "▎", font: BODY_FONT, size: ptToHalfPt(14), color: data.accentColor || options?.accentColor || "4f46e5" }),
          new TextRun({ text: ` ${heading}`, font: BODY_FONT, size: ptToHalfPt(14), bold: true }),
        ],
        spacing: { before: 240, after: 120 },
      }))
    } else {
      paragraphs.push(new Paragraph({
        children: [new TextRun({ text: heading, font: BODY_FONT, size: HEADING_SIZES[level] || HEADING_SIZES[1], bold: true })],
        heading: HEADING_LEVELS[level - 1] || HeadingLevel.HEADING_1,
        spacing: { before: 240, after: 120 },
      }))
    }
  }
  if (content) {
    paragraphs.push(...parseMarkdownToParagraphs(content))
  }
  return paragraphs
}

function renderCodeBlock(data: any): Paragraph[] {
  const paragraphs: Paragraph[] = []
  const code = data.code || ""
  const variant = (data.variant || "default") as string
  const lang = data.language || "text"

  if (variant === "terminal") {
    paragraphs.push(new Paragraph({
      children: [new TextRun({ text: `$ ${lang}`, font: CODE_FONT, size: ptToHalfPt(9), color: "00AA00" })],
      shading: { type: ShadingType.CLEAR, color: "1E1E1E", fill: "1E1E1E" },
      spacing: { before: 80, after: 0 },
      indent: { left: twipInches(0.25) },
      border: {
        top: { style: BorderStyle.SINGLE, size: 1, color: "333333" },
        left: { style: BorderStyle.SINGLE, size: 1, color: "333333" },
        right: { style: BorderStyle.SINGLE, size: 1, color: "333333" },
      },
    }))
    paragraphs.push(new Paragraph({
      children: [new TextRun({ text: code, font: CODE_FONT, size: ptToHalfPt(9.5), color: "D4D4D4" })],
      spacing: { before: 0, after: 80 },
      indent: { left: twipInches(0.25) },
      shading: { type: ShadingType.CLEAR, color: "1E1E1E", fill: "1E1E1E" },
      border: {
        bottom: { style: BorderStyle.SINGLE, size: 1, color: "333333" },
        left: { style: BorderStyle.SINGLE, size: 1, color: "333333" },
        right: { style: BorderStyle.SINGLE, size: 1, color: "333333" },
      },
    }))
  } else if (variant === "minimal") {
    paragraphs.push(new Paragraph({
      children: [new TextRun({ text: code, font: CODE_FONT, size: ptToHalfPt(9.5) })],
      spacing: { before: 40, after: 40 },
      indent: { left: twipInches(0.25) },
      shading: { type: ShadingType.CLEAR, color: "F9F9F9", fill: "F9F9F9" },
    }))
  } else {
    paragraphs.push(new Paragraph({
      children: [new TextRun({ text: code, font: CODE_FONT, size: ptToHalfPt(9.5) })],
      spacing: { before: 80, after: 80 },
      indent: { left: twipInches(0.25) },
      shading: { type: ShadingType.CLEAR, color: "F5F5F5", fill: "F5F5F5" },
      border: {
        top: { style: BorderStyle.SINGLE, size: 1, color: "DDDDDD" },
        bottom: { style: BorderStyle.SINGLE, size: 1, color: "DDDDDD" },
        left: { style: BorderStyle.SINGLE, size: 1, color: "DDDDDD" },
        right: { style: BorderStyle.SINGLE, size: 1, color: "DDDDDD" },
      },
    }))
  }
  return paragraphs
}

function renderImageBlock(data: any, imageMap: Map<string, ArrayBuffer>, labels?: Partial<PdfOptions>): Paragraph[] {
  const paragraphs: Paragraph[] = []
  const caption = data.caption || ""
  const widthStr = data.width || "100%"
  const alignment = (data.alignment || "center") as string

  if (data._imageId && imageMap.has(data._imageId)) {
    const buf = imageMap.get(data._imageId)!

    let imgWidth = PAGE_CONTENT_WIDTH_TWIPS
    if (typeof widthStr === "string" && widthStr.endsWith("%")) {
      const pct = parseFloat(widthStr) / 100
      imgWidth = Math.round(PAGE_CONTENT_WIDTH_TWIPS * pct)
    } else if (typeof widthStr === "string" && widthStr.endsWith("pt")) {
      imgWidth = Math.round(parseFloat(widthStr) * 20)
    } else if (typeof widthStr === "number") {
      imgWidth = Math.round(widthStr * 20)
    }

    const aspectRatio =
      data.naturalWidth && data.naturalHeight
        ? data.naturalHeight / data.naturalWidth
        : 0.75
    const imgHeight = Math.round(imgWidth * aspectRatio)

    const imgType = (() => {
      const ext = (data._ext || "").toLowerCase()
      if (ext === "png") return "png" as const
      if (ext === "jpg" || ext === "jpeg") return "jpg" as const
      if (ext === "gif") return "gif" as const
      if (ext === "bmp") return "bmp" as const
      return "png" as const
    })()
    paragraphs.push(new Paragraph({
      children: [new ImageRun({
        data: buf,
        transformation: { width: imgWidth, height: imgHeight },
        type: imgType,
      })],
      alignment: alignment === "left" ? AlignmentType.LEFT as any : alignment === "right" ? AlignmentType.RIGHT as any : AlignmentType.CENTER as any,
      spacing: { before: 120, after: 60 },
    }))
  }

  if (caption) {
    const figEnabled = labels?.figureLabels ?? true
    if (figEnabled) {
      labelCounters.figure++
      paragraphs.push(labelParagraph(labels?.figureLabelPrefix || "Figure", labelCounters.figure, caption))
    } else {
      paragraphs.push(new Paragraph({
        children: [new TextRun({ text: caption, font: BODY_FONT, size: ptToHalfPt(9.5), italics: true, color: "666666" })],
        spacing: { after: 120 },
        alignment: AlignmentType.CENTER,
      }))
    }
  }
  return paragraphs
}

function renderTableBlock(data: any, _labels?: Partial<PdfOptions>): Table {
  const headers: string[] = data.headers || []
  const rows: string[][] = data.rows || []
  const variant = (data.variant || "default") as string
  const showHeader = data.showHeader !== false

  const tableRows: TableRow[] = []
  const isMinimal = variant === "minimal"

  if (headers.length > 0 && showHeader) {
    tableRows.push(new TableRow({
      tableHeader: true,
      children: headers.map((h) => new TableCell({
        children: [new Paragraph({ children: [new TextRun({ text: h, font: BODY_FONT, size: BODY_SIZE, bold: true })], alignment: AlignmentType.CENTER })],
        shading: isMinimal ? undefined : { type: ShadingType.CLEAR, color: "E8E8E8", fill: "E8E8E8" },
        width: { size: Math.floor(100 / headers.length), type: WidthType.PERCENTAGE },
      })),
    }))
  }

  for (const row of rows) {
    tableRows.push(new TableRow({
      children: row.map((cell) => new TableCell({
        children: [new Paragraph({ children: processInlineMarkdown(cell), spacing: { after: 40 } })],
      })),
    }))
  }

  const table = new Table({
    rows: tableRows,
    width: { size: 100, type: WidthType.PERCENTAGE },
  })

  return table
}

function renderTableCaption(data: any, labels?: Partial<PdfOptions>): Paragraph[] {
  const caption = data.caption || ""
  if (!caption) return []

  const tblEnabled = labels?.tableLabels ?? true
  if (tblEnabled) {
    labelCounters.table++
    return [labelParagraph(labels?.tableLabelPrefix || "Table", labelCounters.table, caption)]
  }
  return [new Paragraph({
    children: [new TextRun({ text: caption, font: BODY_FONT, size: ptToHalfPt(9.5), italics: true, color: "666666" })],
    spacing: { after: 120, before: 60 },
    alignment: AlignmentType.CENTER,
  })]
}

function renderProblemBlock(data: any): Paragraph[] {
  const paragraphs: Paragraph[] = []
  const num = data.number || 1
  const question = data.question || ""
  const solution = data.solution || ""
  const variant = (data.variant || "standard") as string

  if (variant === "compact") {
    paragraphs.push(new Paragraph({
      children: [new TextRun({ text: `Problem ${num}`, font: BODY_FONT, size: ptToHalfPt(11), bold: true })],
      spacing: { before: 120, after: 40 },
    }))
    paragraphs.push(new Paragraph({
      children: processInlineMarkdown(question),
      spacing: { after: 60 },
    }))
    if (solution) {
      paragraphs.push(new Paragraph({
        children: [new TextRun({ text: solution, font: BODY_FONT, size: BODY_SIZE, italics: true })],
        spacing: { after: 120 },
      }))
    }
  } else if (variant === "boxed") {
    const boxChildren: Paragraph[] = []
    boxChildren.push(new Paragraph({
      children: [new TextRun({ text: `Problem ${num}`, font: BODY_FONT, size: ptToHalfPt(12), bold: true })],
      spacing: { after: 80 },
    }))
    boxChildren.push(new Paragraph({
      children: [new TextRun({ text: "Question: ", bold: true, font: BODY_FONT, size: BODY_SIZE }), ...processInlineMarkdown(question)],
      spacing: { after: 60 },
    }))
    if (solution) {
      boxChildren.push(new Paragraph({
        children: [new TextRun({ text: "Solution: ", bold: true, font: BODY_FONT, size: BODY_SIZE }), ...processInlineMarkdown(solution)],
        spacing: { after: 40 },
      }))
    }
    paragraphs.push(...boxChildren)
  } else {
    paragraphs.push(new Paragraph({
      children: [new TextRun({ text: `${num}. `, font: BODY_FONT, size: BODY_SIZE, bold: true }), ...processInlineMarkdown(question)],
      spacing: { before: 120, after: 60 },
    }))
    if (solution) {
      paragraphs.push(new Paragraph({
        children: [new TextRun({ text: "Solution: ", bold: true, font: BODY_FONT, size: BODY_SIZE }), ...processInlineMarkdown(solution)],
        indent: { left: twipInches(0.3) },
        spacing: { after: 120 },
      }))
    }
  }
  return paragraphs
}

function renderTocBlock(data: any): Paragraph[] {
  return [
    new Paragraph({
      children: [new TextRun({ text: data.title || "Table of Contents", font: BODY_FONT, size: HEADING_SIZES[1], bold: true })],
      heading: HeadingLevel.HEADING_1,
      spacing: { before: 240, after: 200 },
    }),
    new Paragraph({ children: [new TableOfContents("Table of Contents", { hyperlink: true })], spacing: { after: 200 } }),
  ]
}

function renderAppendixBlock(data: any): Paragraph[] {
  const paragraphs: Paragraph[] = []
  if (data.title) {
    paragraphs.push(new Paragraph({
      children: [new TextRun({ text: data.title, font: BODY_FONT, size: HEADING_SIZES[1], bold: true })],
      heading: HeadingLevel.HEADING_1,
      spacing: { before: 240, after: 120 },
    }))
  }
  if (data.content) {
    paragraphs.push(...parseMarkdownToParagraphs(data.content))
  }
  return paragraphs
}

function renderMathBlock(data: any, labels?: Partial<PdfOptions>): Paragraph[] {
  const equation = data.equation || ""
  const caption = data.caption || ""
  const isBlock = data.isBlock !== false

  if (!equation.trim()) return []

  const paragraphs: Paragraph[] = []
  if (isBlock) {
    paragraphs.push(new Paragraph({
      children: [new TextRun({ text: equation, font: CODE_FONT, size: ptToHalfPt(10), italics: true })],
      alignment: AlignmentType.CENTER,
      spacing: { before: 120, after: 60 },
    }))
  } else {
    paragraphs.push(new Paragraph({
      children: [new TextRun({ text: equation, font: CODE_FONT, size: ptToHalfPt(10), italics: true })],
      spacing: { before: 60, after: 60 },
    }))
  }

  if (caption) {
    const mathEnabled = labels?.mathLabels ?? true
    if (mathEnabled) {
      labelCounters.math++
      paragraphs.push(labelParagraph(labels?.mathLabelPrefix || "Equation", labelCounters.math, caption))
    } else {
      paragraphs.push(new Paragraph({
        children: [new TextRun({ text: caption, font: BODY_FONT, size: ptToHalfPt(9.5), italics: true, color: "666666" })],
        spacing: { after: 120 },
        alignment: AlignmentType.CENTER,
      }))
    }
  }
  return paragraphs
}

function renderBarChartBlock(data: any): Paragraph[] {
  const paragraphs: Paragraph[] = []
  if (data.title) {
    paragraphs.push(new Paragraph({
      children: [new TextRun({ text: `[Chart: ${data.title}]`, font: BODY_FONT, size: BODY_SIZE, italics: true, color: "666666" })],
      alignment: AlignmentType.CENTER,
      spacing: { before: 120, after: 60 },
    }))
  }
  if (data.caption) {
    paragraphs.push(new Paragraph({
      children: [new TextRun({ text: data.caption, font: BODY_FONT, size: ptToHalfPt(9.5), italics: true, color: "666666" })],
      spacing: { after: 120 },
      alignment: AlignmentType.CENTER,
    }))
  }
  return paragraphs
}

function renderCalloutBlock(data: any): Paragraph[] {
  const variant: string = data.variant || "info"
  const colors: Record<string, string> = {
    info: "3B82F6",
    warning: "F59E0B",
    tip: "10B981",
    danger: "EF4444",
    note: "6B7280",
  }
  const hexColor = colors[variant] || "3B82F6"
  const md = data.content || ""
  const tokens = marked.lexer(md)
  const items: Paragraph[] = []
  for (const token of tokens) {
    if (token.type === "space") continue
    if (token.type === "paragraph") {
      const runs = renderInlineTokens((token as any).tokens || [])
      items.push(new Paragraph({
        children: runs,
        spacing: { before: 40, after: 40 },
        shading: { type: ShadingType.CLEAR, fill: `${hexColor}`, color: "auto" },
        indent: { left: convertInchesToTwip(0.25) },
        border: { left: { style: BorderStyle.SINGLE, size: 12, color: hexColor, space: 4 } },
      }))
    } else {
      const rendered = renderBlockToken(token)
      for (const p of rendered) {
        ;(p as any).options = {
          ...(p as any).options,
          shading: { type: ShadingType.CLEAR, fill: `${hexColor}`, color: "auto" },
          indent: { left: convertInchesToTwip(0.25) },
          border: { left: { style: BorderStyle.SINGLE, size: 12, color: hexColor, space: 4 } },
        }
        items.push(p)
      }
    }
  }
  if (items.length === 0) {
    items.push(new Paragraph({
      children: [new TextRun({ text: md, font: BODY_FONT, size: BODY_SIZE })],
      spacing: { before: 60, after: 60 },
      shading: { type: ShadingType.CLEAR, fill: `${hexColor}`, color: "auto" },
      indent: { left: convertInchesToTwip(0.25) },
      border: { left: { style: BorderStyle.SINGLE, size: 12, color: hexColor, space: 4 } },
    }))
  }
  return items
}

function renderBlockquoteBlock(data: any): Paragraph[] {
  const md = data.quote || ""
  const tokens = marked.lexer(md)
  const items: Paragraph[] = []
  for (const token of tokens) {
    if (token.type === "space") continue
    if (token.type === "paragraph") {
      const runs = renderInlineTokens((token as any).tokens || [])
      items.push(new Paragraph({
        children: runs,
        spacing: { before: 60, after: 60 },
        indent: { left: convertInchesToTwip(0.5), right: convertInchesToTwip(0.25) },
        shading: { type: ShadingType.CLEAR, fill: "F5F5F5", color: "auto" },
        border: { left: { style: BorderStyle.SINGLE, size: 8, color: "999999", space: 4 } },
      }))
    } else {
      items.push(...renderBlockToken(token))
    }
  }
  if (items.length === 0) {
    items.push(new Paragraph({
      children: [new TextRun({ text: md, font: BODY_FONT, size: BODY_SIZE, italics: true })],
      spacing: { before: 60, after: 60 },
      indent: { left: convertInchesToTwip(0.5) },
      shading: { type: ShadingType.CLEAR, fill: "F5F5F5", color: "auto" },
      border: { left: { style: BorderStyle.SINGLE, size: 8, color: "999999", space: 4 } },
    }))
  }
  if (data.citation) {
    items.push(new Paragraph({
      children: [new TextRun({ text: `— ${data.citation}`, font: BODY_FONT, size: ptToHalfPt(9), color: "666666", italics: true })],
      alignment: AlignmentType.RIGHT,
      spacing: { before: 40, after: 80 },
    }))
  }
  return items
}

function renderDefinitionBlock(data: any): Paragraph[] {
  const items: Paragraph[] = []
  const term = data.term || ""
  const def = data.definition || ""
  if (!term && !def) return []
  items.push(new Paragraph({
    children: [
      new TextRun({ text: term, font: BODY_FONT, size: BODY_SIZE, bold: true }),
      new TextRun({ text: ": ", font: BODY_FONT, size: BODY_SIZE }),
    ],
    spacing: { before: 40, after: 0 },
  }))
  if (def) {
    items.push(...parseMarkdownToParagraphs(def))
  }
  return items
}

function renderContactBlock(data: any): Paragraph[] {
  const { name, title, email, phone, location, links } = data
  const layout: string = data.layout || "horizontal"
  if (!name && !title && !email && !phone && !location && !links?.length) return []

  const items: Paragraph[] = []

  if (name) {
    items.push(new Paragraph({
      children: [new TextRun({ text: name, font: BODY_FONT, size: ptToHalfPt(24), bold: true })],
      alignment: AlignmentType.CENTER,
      spacing: { after: 40 },
    }))
  }

  const infoRuns: (TextRun | ExternalHyperlink)[] = []

  const addInfoItem = (text: string) => {
    if (infoRuns.length > 0) {
      infoRuns.push(new TextRun({ text: "  ·  ", font: BODY_FONT, size: ptToHalfPt(10), color: "888888" }))
    }
    infoRuns.push(new TextRun({ text, font: BODY_FONT, size: ptToHalfPt(10), color: "555555" }))
  }

  if (title) addInfoItem(title)
  if (email) {
    if (infoRuns.length > 0) {
      infoRuns.push(new TextRun({ text: "  ·  ", font: BODY_FONT, size: ptToHalfPt(10), color: "888888" }))
    }
    infoRuns.push(new TextRun({ text: email, font: BODY_FONT, size: ptToHalfPt(10), color: "555555" }))
  }
  if (phone) addInfoItem(phone)
  if (location) addInfoItem(location)

  for (const link of links || []) {
    if (link.url) {
      if (infoRuns.length > 0) {
        infoRuns.push(new TextRun({ text: "  ·  ", font: BODY_FONT, size: ptToHalfPt(10), color: "888888" }))
      }
      const label = link.label || link.url
      infoRuns.push(new ExternalHyperlink({
        children: [new TextRun({ text: label, font: BODY_FONT, size: ptToHalfPt(10) })],
        link: link.url,
      }))
    }
  }

  if (infoRuns.length > 0) {
    if (layout === "stacked") {
      for (const run of infoRuns) {
        if (run instanceof TextRun) {
          items.push(new Paragraph({
            children: [run],
            alignment: AlignmentType.CENTER,
            spacing: { after: 20 },
          }))
        } else if (run instanceof ExternalHyperlink) {
          items.push(new Paragraph({
            children: [run],
            alignment: AlignmentType.CENTER,
            spacing: { after: 20 },
          }))
        }
      }
    } else {
      items.push(new Paragraph({
        children: infoRuns,
        alignment: AlignmentType.CENTER,
        spacing: { after: 40 },
      }))
    }
  }

  return items
}

function renderExperienceBlock(data: any): Paragraph[] {
  const { company, location, role, startDate, endDate, isCurrent, description, bullets, technologies } = data
  if (!company && !role) return []

  const items: Paragraph[] = []

  items.push(new Paragraph({
    tabStops: [{ type: TabStopType.RIGHT, position: PAGE_CONTENT_WIDTH_TWIPS }],
    children: [
      new TextRun({ text: role || "", font: BODY_FONT, size: ptToHalfPt(11), bold: true, color: "1a1a1a" }),
      ...(company ? [
        new TextRun({ text: "  ", font: BODY_FONT, size: ptToHalfPt(10) }),
        new TextRun({ text: `at ${company}`, font: BODY_FONT, size: ptToHalfPt(10), color: "777777" }),
      ] : []),
      new Tab(),
      new TextRun({ text: `${startDate || ""}${(endDate || isCurrent) ? " — " : ""}${isCurrent ? "Present" : endDate || ""}`, font: BODY_FONT, size: ptToHalfPt(9), color: "888888" }),
    ],
    spacing: { before: 160, after: 20 },
  }))

  if (location) {
    items.push(new Paragraph({
      tabStops: [{ type: TabStopType.RIGHT, position: PAGE_CONTENT_WIDTH_TWIPS }],
      children: [
        new Tab(),
        new TextRun({ text: location, font: BODY_FONT, size: ptToHalfPt(9), color: "888888" }),
      ],
      spacing: { before: 0, after: 60 },
    }))
  }

  if (description) {
    items.push(...parseMarkdownToParagraphs(description))
  }

  if (bullets?.length > 0 && bullets[0]) {
    for (const b of bullets) {
      if (b.trim()) {
        items.push(new Paragraph({
          children: processInlineMarkdown(b),
          bullet: { level: 0 },
          spacing: { after: 20 },
        }))
      }
    }
  }

  if (technologies?.length > 0) {
    items.push(new Paragraph({
      children: [new TextRun({
        text: technologies.filter(Boolean).join("  \\  "),
        font: BODY_FONT,
        size: ptToHalfPt(8.5),
        color: "999999",
      })],
      spacing: { before: 40, after: 120 },
    }))
  }

  return items
}

function renderEducationBlock(data: any): Paragraph[] {
  const { school, degree, field, startDate, endDate, gpa, honors, relevantCoursework } = data
  if (!school) return []

  const items: Paragraph[] = []

  items.push(new Paragraph({
    tabStops: [{ type: TabStopType.RIGHT, position: PAGE_CONTENT_WIDTH_TWIPS }],
    children: [
      new TextRun({ text: school, font: BODY_FONT, size: ptToHalfPt(11), bold: true, color: "1a1a1a" }),
      new Tab(),
      new TextRun({ text: `${startDate || ""}${endDate ? " — " + endDate : ""}`, font: BODY_FONT, size: ptToHalfPt(9), color: "888888" }),
    ],
    spacing: { before: 160, after: 20 },
  }))

  if (degree || field) {
    items.push(new Paragraph({
      children: [
        new TextRun({
          text: [degree, field].filter(Boolean).join(", "),
          font: BODY_FONT,
          size: ptToHalfPt(10),
          color: "777777",
        }),
      ],
      spacing: { after: 20 },
    }))
  }

  if (gpa) {
    items.push(new Paragraph({
      children: [new TextRun({ text: `GPA: ${gpa}`, font: BODY_FONT, size: ptToHalfPt(9), color: "555555" })],
      spacing: { after: 20 },
    }))
  }

  if (honors) {
    items.push(new Paragraph({
      children: [new TextRun({ text: honors, font: BODY_FONT, size: ptToHalfPt(9), color: "555555" })],
      spacing: { after: 20 },
    }))
  }

  if (relevantCoursework) {
    items.push(new Paragraph({
      children: [new TextRun({
        text: `Relevant Coursework: ${relevantCoursework}`,
        font: BODY_FONT,
        size: ptToHalfPt(9),
        color: "888888",
      })],
      spacing: { after: 40 },
    }))
  }

  return items
}

function renderListBlock(data: any): Paragraph[] {
  const { ordered, items } = data
  if (!items?.length) return []
  return items.filter(Boolean).map((item: string) => {
    const opts: any = {
      children: [new TextRun({ text: item, font: BODY_FONT, size: ptToHalfPt(11) })],
      spacing: { before: 40, after: 40 },
    }
    if (ordered) opts.numbering = { reference: "ordered-list", level: 0 }
    else opts.bullet = { level: 0 }
    return new Paragraph(opts)
  })
}

function renderFootnoteBlock(data: any): Paragraph[] {
  const { content } = data
  if (!content) return []
  return [new Paragraph({
    children: [new TextRun({ text: content, font: BODY_FONT, size: ptToHalfPt(9), italics: true })],
    spacing: { before: 80, after: 80 },
  })]
}

function renderProjectBlock(data: any): Paragraph[] {
  const { name, role: prole, url, description, technologies, bullets, startDate, endDate } = data
  if (!name) return []

  const items: Paragraph[] = []

  items.push(new Paragraph({
    tabStops: [{ type: TabStopType.RIGHT, position: PAGE_CONTENT_WIDTH_TWIPS }],
    children: [
      new TextRun({ text: name, font: BODY_FONT, size: ptToHalfPt(11), bold: true, color: "1a1a1a" }),
      new Tab(),
      new TextRun({ text: `${startDate || ""}${endDate ? " — " + endDate : ""}`, font: BODY_FONT, size: ptToHalfPt(9), color: "888888" }),
    ],
    spacing: { before: 160, after: 20 },
  }))

  if (prole) {
    items.push(new Paragraph({
      children: [new TextRun({ text: prole, font: BODY_FONT, size: ptToHalfPt(10), color: "777777" })],
      spacing: { after: 20 },
    }))
  }

  if (url) {
    items.push(new Paragraph({
      children: [new ExternalHyperlink({
        children: [new TextRun({ text: url.replace(/^https?:\/\//, ""), font: BODY_FONT, size: ptToHalfPt(10) })],
        link: url,
      })],
      spacing: { after: 40 },
    }))
  }

  if (description) {
    items.push(...parseMarkdownToParagraphs(description))
  }

  if (bullets?.length > 0 && bullets[0]) {
    for (const b of bullets) {
      if (b.trim()) {
        items.push(new Paragraph({
          children: processInlineMarkdown(b),
          bullet: { level: 0 },
          spacing: { after: 20 },
        }))
      }
    }
  }

  if (technologies?.length > 0) {
    items.push(new Paragraph({
      children: [new TextRun({
        text: technologies.filter(Boolean).join("  \\  "),
        font: BODY_FONT,
        size: ptToHalfPt(8.5),
        color: "999999",
      })],
      spacing: { before: 40, after: 120 },
    }))
  }

  return items
}

const docxRenderers: DocxRendererMap = {
  heading: (data, _imageMap, labels) => renderHeadingBlock(data, labels),
  paragraph: (data) => renderParagraphBlock(data),
  section: (data, _imageMap, labels) => renderSectionBlock(data, labels),
  code: (data) => renderCodeBlock(data),
  image: (data, _imageMap, labels) => renderImageBlock(data, _imageMap as Map<string, ArrayBuffer>, labels),
  problem: (data) => renderProblemBlock(data),
  table: (data, _imageMap, labels) => {
    const items: (Paragraph | Table)[] = [renderTableBlock(data, labels)]
    items.push(...renderTableCaption(data, labels))
    return items
  },
  toc: (data) => renderTocBlock(data),
  appendix: (data) => renderAppendixBlock(data),
  hr: (data) => {
    const hrVariant = ((data as any).variant || "line") as string
    switch (hrVariant) {
      case "dashed":
        return [new Paragraph({
          border: { bottom: { style: BorderStyle.DASHED, size: 2, color: "888888", space: 1 } },
          spacing: { before: 120, after: 120 },
        })]
      case "dotted":
        return [new Paragraph({
          border: { bottom: { style: BorderStyle.DOTTED, size: 1, color: "666666", space: 1 } },
          spacing: { before: 120, after: 120 },
        })]
      case "thick":
        return [new Paragraph({
          border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: "CCCCCC", space: 1 } },
          spacing: { before: 120, after: 120 },
        })]
      case "spacer":
        return [new Paragraph({ spacing: { before: 240, after: 240 } })]
      default:
        return [new Paragraph({ thematicBreak: true, spacing: { before: 120, after: 120 } })]
    }
  },
  pagebreak: () => [new Paragraph({ children: [new PageBreak()] })],
  math: (data, _imageMap, labels) => renderMathBlock(data, labels),
  barchart: (data) => renderBarChartBlock(data),
  mermaid: (data, _imageMap, labels) => renderImageBlock(data, _imageMap as Map<string, ArrayBuffer>, labels),
  drawing: (data, _imageMap, labels) => renderImageBlock(data, _imageMap as Map<string, ArrayBuffer>, labels),
  callout: (data) => renderCalloutBlock(data),
  blockquote: (data) => renderBlockquoteBlock(data),
  definition: (data) => renderDefinitionBlock(data),
  contact: (data) => renderContactBlock(data),
  experience: (data) => renderExperienceBlock(data),
  education: (data) => renderEducationBlock(data),
  project: (data) => renderProjectBlock(data),
  shape: () => [],
  list: (data) => renderListBlock(data),
  footnote: (data) => renderFootnoteBlock(data),
  ref: () => [],
  bibliography: () => [],
}

function renderBlock(block: any, imageMap: Map<string, ArrayBuffer>, labels?: Partial<PdfOptions>): (Paragraph | Table)[] {
  const renderer = docxRenderers[block.type as BlockType]
  if (!renderer) return []
  const result = renderer(block.data, imageMap, labels)
  return Array.isArray(result) ? result : [result]
}

export async function blocksToDocxBlob(
  title: string,
  blocks: any[],
  images: Array<{ id: string; file: File }>,
  options?: Partial<PdfOptions>,
): Promise<Blob> {
  const size = getPageSize(options?.paperSize || "a4")
  const margin = getMarginTwips(options?.margin || "normal", options?.customMargins)
  resetLabelCounters()

  const imageMap = new Map<string, ArrayBuffer>()
  for (const img of images) {
    const buf = await img.file.arrayBuffer()
    imageMap.set(img.id, buf)
  }

  const children: (Paragraph | Table)[] = []

  // Cover page (document-level config) renders before all blocks.
  const cover = options?.coverPage
  if (cover?.enabled) {
    children.push(...renderCoverBlock(cover, options))
    children.push(new Paragraph({ children: [new PageBreak()] }))
  }

  for (const block of blocks) {
    children.push(...renderBlock(block, imageMap, options))
  }

  const accentColor = options?.accentColor || undefined

  const headerChildren: Paragraph[] = []
  if (options?.header !== false) {
    headerChildren.push(new Paragraph({
      children: [new TextRun({ text: title, font: BODY_FONT, size: ptToHalfPt(9), color: "888888" })],
      alignment: AlignmentType.RIGHT,
    }))
  }

  const footerChildren: Paragraph[] = []
  if (options?.pageNumbers !== false) {
    footerChildren.push(new Paragraph({
      children: [new TextRun({ text: "Page ", font: BODY_FONT, size: ptToHalfPt(9), color: "888888" }), new TextRun({ children: [PageNumber.CURRENT], font: BODY_FONT, size: ptToHalfPt(9), color: "888888" })],
      alignment: AlignmentType.CENTER,
    }))
  } else if (options?.footer !== false) {
    footerChildren.push(new Paragraph({
      children: [new TextRun({ text: title, font: BODY_FONT, size: ptToHalfPt(9), color: "888888" })],
      alignment: AlignmentType.CENTER,
    }))
  }

  const doc = new Document({
    title,
    description: `Generated by Underleaf`,
    styles: {
      paragraphStyles: [
        {
          id: "Heading1",
          name: "Heading 1",
          basedOn: "Normal",
          next: "Normal",
          quickFormat: true,
          run: { size: HEADING_SIZES[1], bold: true, font: BODY_FONT, color: accentColor },
          paragraph: { spacing: { before: 240, after: 120 } },
        },
        {
          id: "Heading2",
          name: "Heading 2",
          basedOn: "Normal",
          next: "Normal",
          quickFormat: true,
          run: { size: HEADING_SIZES[2], bold: true, font: BODY_FONT, color: accentColor },
          paragraph: { spacing: { before: 200, after: 100 } },
        },
        {
          id: "Heading3",
          name: "Heading 3",
          basedOn: "Normal",
          next: "Normal",
          quickFormat: true,
          run: { size: HEADING_SIZES[3], bold: true, font: BODY_FONT, color: accentColor },
          paragraph: { spacing: { before: 160, after: 80 } },
        },
        {
          id: "Heading4",
          name: "Heading 4",
          basedOn: "Normal",
          next: "Normal",
          quickFormat: true,
          run: { size: HEADING_SIZES[4], bold: true, font: BODY_FONT, color: accentColor },
          paragraph: { spacing: { before: 120, after: 60 } },
        },
      ],
    },
    numbering: {
      config: [
        {
          reference: "ordered-list",
          levels: [
            {
              level: 0,
              format: "decimal",
              text: "%1.",
              alignment: AlignmentType.LEFT,
              style: {
                paragraph: { indent: { left: twipInches(0.5), hanging: twipInches(0.25) } },
              },
            },
          ],
        },
      ],
    },
    features: {
      updateFields: true,
    },
    sections: [
      {
        properties: {
          page: {
            size,
            margin,
          },
        },
        headers: headerChildren.length > 0 ? {
          default: new Header({ children: headerChildren }),
        } : undefined,
        footers: footerChildren.length > 0 ? {
          default: new Footer({ children: footerChildren }),
        } : undefined,
        children: children.length > 0 ? children : [new Paragraph({ children: [new TextRun({ text: title })], heading: HeadingLevel.HEADING_1 }), new Paragraph({ children: [new TextRun("No content")] })],
      },
    ],
  })

  return await Packer.toBlob(doc)
}
