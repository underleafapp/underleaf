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
  filename: string
  caption: string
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

export interface CompileRequest {
  title: string
  template: string
  blocks: Block[]
}

export interface CompileResponse {
  id: string
  status: "queued"
  position?: number
}

export interface StatusResponse {
  id: string
  status: "queued" | "processing" | "done" | "error"
  position?: number
  pdfUrl?: string
  error?: string
}
