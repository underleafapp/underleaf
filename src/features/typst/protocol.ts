/** Messages between the page and the Typst worker (`typst.worker.ts`). */

/** A line of text as Typst set it. Lengths are points from the top of the page. */
export interface EngineLine {
  /** UTF-16 offset into the block's text where the line starts. */
  start: number
  /** 1-based page. */
  page: number
  top: number
  baseline: number
  bottom: number
  /** Typst hyphenated the word at the end of this line. */
  hyphen: boolean
}

export interface EngineBlock {
  id: string
  page: number
  top: number
  endPage: number
  bottom: number
  /** Lines of a top-level text block (paragraphs, headings, quotes); empty for anything else. */
  lines: EngineLine[]
}

export interface EngineDiagnostic {
  code: string
  severity: string
  message: string
  node_id?: string | null
}

export interface PageMap {
  pageCount: number
  /** Points. */
  pageWidth: number
  pageHeight: number
  blocks: EngineBlock[]
  diagnostics: EngineDiagnostic[]
}

export interface EngineAssets {
  /** Image bytes by the key the document's `img` nodes carry as `url`. */
  images?: [string, Uint8Array][]
  /** Figure SVG (or an image data URL) by node id. */
  figures?: [string, string][]
  removedFigures?: string[]
}

export type ToWorker =
  | { type: "assets"; assets: EngineAssets }
  /** Only the newest layout runs; older ones still waiting are dropped. */
  | { type: "layout"; seq: number; document: string }
  | { type: "pdf"; id: number; document: string }
  | { type: "png"; id: number; document: string; page: number; ppi: number }

export type FromWorker =
  | { type: "ready"; ms: number }
  | { type: "layout"; seq: number; map: PageMap; ms: number }
  | { type: "layout-error"; seq: number; message: string }
  | { type: "file"; id: number; bytes: Uint8Array; pageCount: number }
  | { type: "file-error"; id: number; message: string }
  | { type: "fatal"; message: string }
