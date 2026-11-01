import type { TElement } from "platejs"
import { THEOREM_COUNTERS, THEOREM_ITALIC_KINDS, THEOREM_NAMES, theoremKindOf, type TheoremCounter } from "@underleaf/document-core/theorem"
import { referenceLabel } from "./render-references"
import type { TypstRenderContext } from "./types"
import { typstWriter } from "./typst-writer"

/**
 * Theorem-like blocks, amsthm style. Numbered kinds are Typst figures of a
 * counter-specific `kind`, so numbering, `ref` and the supplement ("Lemma 3")
 * come from the compiler; a document-level show rule drops the figure chrome.
 * Theorem, lemma, proposition and corollary share one counter, definition,
 * remark and example have their own, and a proof is plain text ending in ∎.
 */

const FIGURE_KIND: Record<TheoremCounter, string> = {
  theorem: "ul-thm", definition: "ul-def", remark: "ul-rem", example: "ul-ex",
}

/** Document-level rule that renders theorem figures as just their body. */
export const THEOREM_PREAMBLE = `#show figure.where(kind: "ul-thm").or(figure.where(kind: "ul-def")).or(figure.where(kind: "ul-rem")).or(figure.where(kind: "ul-ex")): it => it.body`

/** End-of-proof mark, set in the math font so the glyph is always available. */
const QED = `#text(font: ("New Computer Modern Math", "Latin Modern Math"), style: "normal")[∎]`

/** Keys that wrap a paragraph in Typst blocks; such a paragraph cannot share a line with the header. */
const STYLE_KEYS = ["listStyleType", "indent", "align", "color", "backgroundColor", "fontSize", "lineHeight", "fontFamily"] as const

function isPlainParagraph(node: TElement | undefined): node is TElement {
  if (!node || (node as Record<string, unknown>).type !== "p") return false
  return STYLE_KEYS.every((key) => (node as Record<string, unknown>)[key] === undefined)
}

export function renderTheorem(node: TElement, ctx: TypstRenderContext): string {
  const record = node as Record<string, unknown>
  const kind = theoremKindOf(record)
  const title = typeof record.title === "string" ? record.title.trim() : ""
  const children = (Array.isArray(record.children) ? record.children : []).filter((child): child is TElement => typeof child === "object" && child !== null)
  const inner: TypstRenderContext = { ...ctx, inContainer: true }
  const services = ctx.services

  const proof = kind === "proof"
  let header: string
  if (proof) {
    header = `#emph[${title ? typstWriter.text(title) : "Proof"}.]`
  } else {
    const counter = THEOREM_COUNTERS[kind]
    const number = `#context counter(figure.where(kind: "${FIGURE_KIND[counter]}")).display("1");`
    header = `#text(style: "normal", weight: "bold")[${THEOREM_NAMES[kind]} ${number}${title ? ` (${typstWriter.text(title)})` : ""}.]`
  }

  // The header shares a line with a plain first paragraph; anything else follows it.
  const inlineFirst = isPlainParagraph(children[0])
  const last = children[children.length - 1]
  const qedInline = proof && children.length > 0 && isPlainParagraph(last)
  const parts: string[] = []
  children.forEach((child, index) => {
    let out = services?.renderNode(child, inner) ?? ""
    if (qedInline && index === children.length - 1) out = `${out}#h(1fr);${QED}`
    if (index === 0 && inlineFirst) out = `${header}#h(0.5em);${out}`
    if (out.trim()) parts.push(out)
  })
  if (!inlineFirst) parts.unshift(header)
  if (proof && !qedInline) parts.push(`#align(right)[${QED}]`)

  const body = parts.join("\n\n")
  const italic = THEOREM_ITALIC_KINDS.has(kind) ? "#set text(style: \"italic\")\n  " : ""
  const block = `#block(width: 100%, breakable: true, above: 1em, below: 1em)[\n  ${italic}${body.replace(/\n/g, "\n  ")}\n]`
  if (proof) return block
  const counter = THEOREM_COUNTERS[kind]
  return `#figure(kind: "${FIGURE_KIND[counter]}", supplement: [${THEOREM_NAMES[kind]}], outlined: false)[\n  ${block.replace(/\n/g, "\n  ")}\n]${referenceLabel(node, ctx)}`
}
