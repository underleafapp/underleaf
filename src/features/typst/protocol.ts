/** What the app's Typst engine answers (`apps/tauri/src-tauri/src/typst.rs`). */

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
  /** Left edge of the line's first glyph, in points from the page's left edge. */
  left?: number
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
  /** A hash of each laid-out page; a page's drawing (`pageSvg`) changes only when its hash does. */
  pages?: string[]
}

export interface PageMapDelta {
  reset: boolean
  pageCount: number
  pageWidth: number
  pageHeight: number
  order?: string[]
  updated: EngineBlock[]
  removed?: string[]
  pages?: string[]
}

export interface EngineAssets {
  /** Image bytes by the key the document's `img` nodes carry as `url`. */
  images?: [string, Uint8Array][]
  /** Figure SVG (or an image data URL) by node id. */
  figures?: [string, string][]
  removedFigures?: string[]
}
