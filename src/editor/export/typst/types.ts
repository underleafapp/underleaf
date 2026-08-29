import type { TElement, TText, Value } from "platejs"

export type { TElement, TText, Value }

export type TypstHeadingNumbering = "1" | "1.1" | "1.1.1" | "I" | "I.1" | "a" | "a.1"

/** Options for the Plate → Typst serialization pass. */
export interface TypstSerializeOptions {
  title?: string
  publishing?: {
    pageNumbers?: boolean
    pageNumberStart?: number
    pageNumberOffset?: number
    header?: boolean
    margin?: "compact" | "normal" | "wide"
    paperSize?: string
    fontFamily?: string
    fontSize?: number
    lineSpacing?: number
    justify?: boolean
    /** Omitted means headings are unnumbered; set a style to opt in. */
    headingNumbering?: TypstHeadingNumbering
    [key: string]: unknown
  }
  /** {{key}} substitutions applied to text leaves before escaping. */
  variables?: Array<{ key: string; value: string }>
}

export interface TypstRenderContext {
  options: TypstSerializeOptions
  variables: Array<{ key: string; value: string }>
}

/**
 * A node-type-driven Typst renderer (plan §21): one function per Plate node
 * type instead of a monolithic switch. Unknown types fall back to rendering
 * their children inline.
 */
export type TypstRenderer = (node: TElement, ctx: TypstRenderContext) => string

export interface SourceMapEntry {
  blockId: string
  startLine: number
  endLine: number
}
