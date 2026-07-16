export type BlockType =
  | "cover"
  | "section"
  | "code"
  | "image"
  | "problem"
  | "table"

export interface CoverBlockData {
  title: string
  author: string
  subject: string
  date: string
  college: string
  registrationNumber: string
}

export interface SectionBlockData {
  heading: string
  content: string
}

export interface CodeBlockData {
  language: string
  code: string
  caption: string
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
}

export type BlockData =
  | CoverBlockData
  | SectionBlockData
  | CodeBlockData
  | ImageBlockData
  | ProblemBlockData
  | TableBlockData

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
