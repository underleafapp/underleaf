export type BlockType =
  | "cover"
  | "section"
  | "code"
  | "image"
  | "problem"
  | "table"
  | "toc"
  | "appendix"
  | "hr"
  | "pagebreak"
  | "math"
  | "barchart"
  | "group"

export interface CoverBlockData {
  title: string
  author: string
  subject: string
  date: string
  college: string
  registrationNumber: string
  lines: { label: string; value: string }[]
  variant?: string
}

export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6

export interface SectionBlockData {
  heading: string
  content: string
  variant?: string
  alignment?: Alignment
  level?: HeadingLevel
}

export interface CodeBlockData {
  language: string
  code: string
  caption: string
  variant?: string
}

export type Alignment = "left" | "center" | "right"

export interface ImageBlockData {
  file: File | null
  preview: string
  caption: string
  width: string
  alignment?: Alignment
  borderRadius?: number
}

export interface ProblemBlockData {
  number: number
  question: string
  solution: string
  variant?: string
}

export interface TableBlockData {
  caption: string
  headers: string[]
  rows: string[][]
  showHeader?: boolean
  variant?: string
}

export interface TocBlockData {
  title: string
}

export interface AppendixBlockData {
  title: string
  content: string
}

export interface HrBlockData {
  variant?: string
}

export interface PageBreakBlockData {
  _placeholder?: never
}

export interface MathBlockData {
  equation: string
  isBlock: boolean
  caption: string
}

export interface BarChartBlockData {
  title: string
  labels: string[]
  datasets: { label: string; data: number[] }[]
  caption: string
  colors?: string[]
  alignment?: Alignment
  barBorderRadius?: number
  showValues?: boolean
}

export interface GroupBlockData {
  title: string
  blocks: Block[]
}

export type BlockData =
  | CoverBlockData
  | SectionBlockData
  | CodeBlockData
  | ImageBlockData
  | ProblemBlockData
  | TableBlockData
  | TocBlockData
  | AppendixBlockData
  | HrBlockData
  | PageBreakBlockData
  | MathBlockData
  | BarChartBlockData
  | GroupBlockData

export interface Block {
  id: string
  type: BlockType
  name?: string
  disabled?: boolean
  data: BlockData
}

export function getDefaultBlockName(type: BlockType): string {
  const names: Record<BlockType, string> = {
    cover: "Cover Page",
    section: "Section",
    code: "Code Block",
    image: "Image",
    problem: "Problem",
    table: "Table",
    toc: "Table of Contents",
    appendix: "Appendix",
    hr: "Horizontal Rule",
    pagebreak: "Page Break",
    math: "Math Equation",
    barchart: "Bar Chart",
    group: "Group",
  }
  return names[type]
}

export interface Assignment {
  id: string
  title: string
  template: string
  blocks: Block[]
  status: "draft" | "queued" | "processing" | "done" | "error"
  pdfUrl?: string
}
