import { computeReferenceNumbering, type ReferenceNumbering } from "@underleaf/document-core/numbering"
import type { BibliographyEntry } from "@underleaf/document-core/references"
import type { TheoremKind } from "@underleaf/document-core/theorem"
import type { PublishingSettings } from "@underleaf/document-core/schema"
import { commentText, safeKey } from "./escape"

export type Rec = Record<string, unknown>

export function isRec(value: unknown): value is Rec {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export interface LatexDiagnostic {
  code: string
  severity: "info" | "warning" | "error"
  message: string
  path?: string[]
}

/** An image the caller has bytes for: the node it belongs to and the file extension it will be written with. */
export interface LatexMedia {
  nodeId: string
  extension: string
}

export interface LatexInput {
  title: string
  content: readonly unknown[]
  publishing: PublishingSettings
  variables?: ReadonlyArray<{ key: string; value: string }>
  media?: readonly LatexMedia[]
}

export interface LatexAsset {
  nodeId: string
  /** Path inside the export folder, e.g. `figures/fig-arch.png`. */
  path: string
}

export interface LatexExport {
  tex: string
  /** Present when the document has a bibliography with entries. */
  bib?: string
  assets: LatexAsset[]
  diagnostics: LatexDiagnostic[]
}

/** The LaTeX class the template maps to: conference is two-column article, thesis is report. */
export type LatexClass = "article" | "report"

/** Per-run state shared by the block and inline serializers. */
export class LatexContext {
  readonly diagnostics: LatexDiagnostic[] = []
  readonly packages = new Set<string>()
  readonly assets: LatexAsset[] = []
  readonly theoremKinds = new Set<TheoremKind>()
  readonly numbering: ReferenceNumbering
  readonly documentClass: LatexClass
  readonly numberedHeadings: boolean
  readonly equationsNumbered: boolean
  readonly footnoteDefinitions = new Map<string, Rec>()
  /** Equations whose TeX failed vetting and was written as text; references to them cannot resolve. */
  readonly unusableEquations = new Set<string>()
  /** Cited keys in the order the text cites them, after key sanitising. */
  readonly citedKeys = new Set<string>()
  /** Bibliography key as the author wrote it to the key written in `\cite` and the `.bib`. */
  readonly keyMap = new Map<string, string>()
  readonly entries: readonly BibliographyEntry[]
  readonly mediaByNode: ReadonlyMap<string, string>
  /** Title taken from the heading that sat right before the bibliography block (the block then prints it). */
  bibliographyTitle?: string
  private readonly labels = new Map<string, string>()
  private readonly labelValues = new Set<string>()
  private readonly dropped = new Map<string, number>()
  private readonly unicodeBlocks = new Set<string>()

  constructor(readonly input: LatexInput, content: readonly unknown[]) {
    this.numberedHeadings = input.publishing.headingNumbering !== undefined
    this.equationsNumbered = input.publishing.equationNumbering !== false
    this.documentClass = input.publishing.chapterBreaks === true ? "report" : "article"
    this.numbering = computeReferenceNumbering(content, { headingNumbering: input.publishing.headingNumbering, equationNumbering: input.publishing.equationNumbering })
    this.entries = [...this.numbering.entries.values()]
    const used = new Set<string>()
    for (const entry of this.entries) {
      let key = safeKey(entry.key)
      for (let suffix = 2; used.has(key); suffix += 1) key = `${safeKey(entry.key)}-${suffix}`
      used.add(key)
      this.keyMap.set(entry.key, key)
    }
    this.mediaByNode = new Map((input.media ?? []).map((item) => [item.nodeId, item.extension.replace(/^\./, "").toLowerCase()]))
  }

  warn(code: string, message: string, blockId?: string, severity: LatexDiagnostic["severity"] = "warning"): void {
    this.diagnostics.push({ code, severity, message, ...(blockId ? { path: [blockId] } : {}) })
  }

  use(...names: string[]): void {
    for (const name of names) this.packages.add(name)
  }

  /** Count a formatting feature that has no LaTeX spelling here; reported once per kind. */
  drop(what: string): void {
    this.dropped.set(what, (this.dropped.get(what) ?? 0) + 1)
  }

  /** A unique, TeX-safe label for a node: `sec:intro`, `fig:architecture`. */
  label(prefix: string, id: string): string {
    const cached = this.labels.get(id)
    if (cached) return cached
    const base = `${prefix}:${safeKey(id)}`
    let value = base
    for (let suffix = 2; this.labelValues.has(value); suffix += 1) value = `${base}-${suffix}`
    this.labelValues.add(value)
    this.labels.set(id, value)
    return value
  }

  isReferenced(id: unknown): boolean {
    return typeof id === "string" && this.numbering.index.referenced.has(id)
  }

  /** A visible marker for content with no LaTeX mapping, plus the diagnostic that names it. */
  omitted(what: string, id: string | undefined, code = "latex-omitted"): string {
    this.warn(code, `${what}${id ? ` (block ${id})` : ""} has no LaTeX form and was omitted; a comment marks its place.`, id)
    return `% UNDERLEAF: ${commentText(what)}${id ? ` (block ${commentText(id)})` : ""} omitted`
  }

  noteUnicode(text: string): void {
    for (const char of text) {
      const code = char.codePointAt(0) ?? 0
      if (code > 0x24f && !(code >= 0x2000 && code <= 0x206f) && !(code >= 0x20a0 && code <= 0x20cf)) this.unicodeBlocks.add(code.toString(16))
    }
  }

  /** The aggregated diagnostics that are only known once everything is written. */
  finalDiagnostics(): LatexDiagnostic[] {
    const out = [...this.diagnostics]
    for (const [what, count] of this.dropped) {
      out.push({ code: "latex-formatting-dropped", severity: "info", message: `${count} ${what} ${count === 1 ? "has" : "have"} no LaTeX form here and ${count === 1 ? "was" : "were"} written as plain text.` })
    }
    if (this.unicodeBlocks.size > 0) {
      out.push({ code: "latex-unicode", severity: "info", message: "The text uses characters pdflatex cannot typeset directly (for example non-Latin scripts). Compile with xelatex or lualatex if pdflatex reports a missing character." })
    }
    return out
  }
}
