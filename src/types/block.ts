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
  | "mermaid"
  | "chart"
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

export interface SectionBlockData {
  heading: string
  content: string
  variant?: string
}

export interface CodeBlockData {
  language: string
  code: string
  caption: string
  variant?: string
}

export interface ImageBlockData {
  file: File | null
  preview: string
  caption: string
  width: string
}

export interface ProblemBlockData {
  number: number
  question: string
  solution: string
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
  _placeholder?: never
}

export interface PageBreakBlockData {
  _placeholder?: never
}

export interface MathBlockData {
  equation: string
  isBlock: boolean
  caption: string
}

export interface MermaidBlockData {
  code: string
  caption: string
  svg: string
  width: string
}

export type ChartType = "bar" | "line" | "pie" | "doughnut" | "polarArea" | "radar"

export interface ChartBlockData {
  chartType: ChartType
  title: string
  labels: string[]
  datasets: { label: string; data: number[] }[]
  caption: string
  chartImage?: string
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
  | MermaidBlockData
  | ChartBlockData
  | GroupBlockData

export interface Block {
  id: string
  type: BlockType
  data: BlockData
}

export interface Assignment {
  id: string
  title: string
  template: string
  blocks: Block[]
  status: "draft" | "queued" | "processing" | "done" | "error"
  pdfUrl?: string
}
