import { THEOREM_NAMES, isTheoremKind } from "@underleaf/document-core/theorem"
import { escapeLatex, commentText } from "./escape"
import { LatexContext, isRec, type Rec } from "./context"

/** Label prefix for each referenceable node type. */
export function labelPrefix(type: string): string {
  if (/^h[1-6]$/.test(type)) return "sec"
  if (type === "equation") return "eq"
  if (type === "table") return "tab"
  if (type === "theorem") return "thm"
  return "fig"
}

function theoremKindOf(ctx: LatexContext, target: string): string | undefined {
  const found = findNode(ctx.input.content, target)
  return found && isTheoremKind(found.kind) ? THEOREM_NAMES[found.kind] : "Theorem"
}

function findNode(content: readonly unknown[], id: string): Rec | undefined {
  const stack: unknown[] = [...content]
  while (stack.length > 0) {
    const node = stack.pop()
    if (!isRec(node)) continue
    if (node.id === id) return node
    if (Array.isArray(node.children)) stack.push(...node.children)
  }
  return undefined
}

/** A `ref` node: `Section~\ref{..}`, `\eqref{..}`, or the heading's title when sections are not numbered. */
export function serializeRef(ctx: LatexContext, node: Rec, blockId: string | undefined): string {
  const targetId = typeof node.target === "string" ? node.target : ""
  const form = node.form === "number" || node.form === "page" ? node.form : "full"
  const target = ctx.numbering.byId.get(targetId)
  if (!target || !ctx.numbering.index.types.has(targetId)) {
    ctx.warn("latex-ref-unresolved", `A cross-reference points at ${targetId ? `"${targetId}"` : "nothing"}, which is not a heading, equation, figure, table or theorem in this document.`, blockId)
    return "\\textbf{??}"
  }
  if (target.kind === "heading" && !ctx.numberedHeadings) {
    // Unnumbered sections cannot be \ref'd; the PDF names them by title.
    const title = escapeLatex(target.detail || "section", { singleLine: true })
    return form === "full" ? `Section \`\`${title}''` : title
  }
  if (target.kind === "equation" && (target.label === undefined || ctx.unusableEquations.has(targetId))) {
    ctx.warn("latex-ref-unresolved", `The equation "${targetId}" could not be typeset, so a reference to it cannot be resolved.`, blockId)
    return "\\textbf{??}"
  }
  const label = ctx.label(labelPrefix(target.type), targetId)
  if (form === "page") return `\\pageref{${label}}`
  if (target.kind === "equation") return form === "number" ? `\\eqref{${label}}` : `Equation~\\eqref{${label}}`
  if (form === "number") return `\\ref{${label}}`
  const supplement = target.kind === "heading"
    ? (ctx.documentClass === "report" && target.type === "h1" ? "Chapter" : "Section")
    : target.kind === "table" ? "Table"
    : target.kind === "theorem" ? theoremKindOf(ctx, targetId) ?? "Theorem"
    : "Figure"
  return `${supplement}~\\ref{${label}}`
}

/** A `cite` node as a natbib command. `\citep` prints "[1]" or "(Author, Year)" by the bibliography style; `\citet` puts the author in the sentence. */
export function serializeCite(ctx: LatexContext, node: Rec, blockId: string | undefined): string {
  const keys = Array.isArray(node.keys) ? node.keys.filter((key): key is string => typeof key === "string" && key !== "") : []
  if (keys.length === 0) {
    ctx.warn("latex-citation-empty", "A citation has no keys and was written as a placeholder.", blockId)
    return "\\textbf{[?]}"
  }
  ctx.use("natbib")
  const written = keys.map((key) => {
    const mapped = ctx.keyMap.get(key)
    if (!mapped) ctx.warn("latex-citation-unresolved", `Citation key "${commentText(key)}" is not in the document's bibliography; LaTeX will print a question mark.`, blockId)
    const out = mapped ?? key.replace(/[^A-Za-z0-9:._+/-]/g, "-")
    ctx.citedKeys.add(out)
    return out
  })
  const locator = typeof node.locator === "string" && node.locator.trim() ? escapeLatex(node.locator.trim(), { singleLine: true }) : ""
  // A `]` in the note would end the optional argument; braces hide it.
  const note = locator ? `[${locator.replace(/\]/g, "{]}")}]` : ""
  return `${node.form === "prose" ? "\\citet" : "\\citep"}${note}{${written.join(",")}}`
}
