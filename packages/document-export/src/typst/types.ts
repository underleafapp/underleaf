import type { TElement, TText, Value } from "platejs"
import type { FrontMatter } from "@underleaf/document-core/front-matter"
import type { ReferenceIndex } from "@underleaf/document-core/references"
import type { VariableContext } from "../variables"

export type { TElement, TText, Value }

export interface TypstDiagnostic {
  /** Stable code for validation issues; other diagnostics derive one from their phase. */
  code?: string
  severity: "error" | "warning" | "info"
  message: string
  phase?: "validation" | "assets" | "serialization" | "compile" | "layout"
  blockId?: string
  range?: string
  package?: string
}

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
    /** Display equations are numbered unless this is false. */
    equationNumbering?: boolean
    /** Title block printed at the start of the body (see document-core front-matter). */
    frontMatter?: FrontMatter
    /** 2 lays the body out in two columns. */
    columns?: 1 | 2
    /** Every h1 starts a new page. */
    chapterBreaks?: boolean
    [key: string]: unknown
  }
  /** {{key}} substitutions applied to text leaves before escaping. */
  variables?: Array<{ key: string; value: string }>
  /** Compile-only assets keyed by canonical Plate node id. */
  assets?: ReadonlyMap<string, SerializedAsset>
}

/** The serializer only needs the virtual filesystem identity and extension. */
export interface SerializedAsset {
  id: string
  ext: string
}

/** A compile-only resolved asset including the bytes used by the compiler. */
export interface ResolvedAsset extends SerializedAsset {
  file: File
}

export interface AssetManifest {
  byNodeId: ReadonlyMap<string, ResolvedAsset>
  diagnostics: TypstDiagnostic[]
  /** Filled by the worker handoff; never embedded in Plate nodes. */
  transferables: ArrayBuffer[]
}

export interface TypstRenderContext {
  options: TypstSerializeOptions
  variables: Array<{ key: string; value: string }>
  diagnostics: TypstDiagnostic[]
  footnotes: Map<string, string>
  footnoteLabels?: Map<string, string>
  assets: ReadonlyMap<string, SerializedAsset>
  /** Full context enables built-in and formatted variables in body leaves. */
  variableContext?: VariableContext
  inContainer?: boolean
  inColumns?: boolean
  /** Resolved refs and citations; absent when serializing a fragment. */
  references?: ReferenceIndex
  /** Recursive services are injected by the central renderer dispatcher. */
  services?: TypstRenderServices
}

export interface TypstRenderServices {
  renderNode: TypstRenderer
  serializeBlockChildren: (node: TElement, ctx: TypstRenderContext) => string
  serializeBlockSequence: (children: TElement[], ctx: TypstRenderContext) => string
  serializeListRun: (nodes: TElement[], ctx: TypstRenderContext) => string
  renderListCluster: (nodes: TElement[], ctx: TypstRenderContext) => { output: string; count: number }
}

/**
 * A node-type-driven Typst renderer (plan §21): one function per Plate node
 * type instead of a monolithic switch. Unknown types render a visible
 * placeholder and emit a serializer diagnostic.
 */
export type TypstRenderer = (node: TElement, ctx: TypstRenderContext) => string

export interface SourceMapEntry {
  blockId: string
  startLine: number
  endLine: number
}
