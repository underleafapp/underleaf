import { isRecord, type Json } from "./underleaf-md-shared"

/**
 * Habits agents bring from plain Markdown and LaTeX that print wrong in a document that numbers
 * things itself: "# 1 Introduction" with heading numbering on prints "1 1 Introduction", and a
 * proof ending in "∎" prints two QED marks. Both are fixed in the parsed blocks before they are
 * written, and each fix is reported as an info diagnostic so the agent knows the document changed.
 */

interface Diagnostic { code: string; severity: "error" | "warning" | "info"; message: string; path?: string[] }

const HEADING = /^h[1-6]$/
/** "1 ", "1. ", "2.3 ", "2.3. " before a heading's words. Segments stay short so "2026 Outlook" is left alone. */
const HEADING_NUMBER = /^\s*(\d{1,2}(?:\.\d{1,2})*)\.?\s+(?=\S)/

function firstText(node: Json): Json | undefined {
  if (typeof node.text === "string") return node
  if (!Array.isArray(node.children)) return undefined
  for (const child of node.children) {
    if (!isRecord(child)) continue
    const found = firstText(child)
    if (found) return found
  }
  return undefined
}

/**
 * Drop hand-typed section numbers when the document numbers headings. One numbered heading could
 * be a title that starts with a number, so a bare "3 Results" is only dropped when at least two
 * headings in the same write carry numbers; a dotted "2.3 Results" always is.
 */
export function dropManualHeadingNumbers(nodes: readonly unknown[], numbering: boolean): Diagnostic[] {
  if (!numbering) return []
  const numbered = nodes.filter(isRecord).filter((node) => HEADING.test(String(node.type))).map((node) => {
    const leaf = firstText(node)
    const match = leaf && typeof leaf.text === "string" ? HEADING_NUMBER.exec(leaf.text) : null
    return match ? { node, leaf: leaf!, match } : undefined
  }).filter((entry) => entry !== undefined)
  const fixed: string[] = []
  for (const { node, leaf, match } of numbered) {
    if (numbered.length < 2 && !match[1]!.includes(".") && !match[0].includes(".")) continue
    leaf.text = (leaf.text as string).slice(match[0].length)
    fixed.push(typeof node.id === "string" ? node.id : "")
  }
  if (!fixed.length) return []
  return [{
    code: "heading-number-removed", severity: "info",
    message: `Removed hand-typed numbers from ${fixed.length} heading${fixed.length === 1 ? "" : "s"}: heading numbering is on, so the document numbers them. Write "# Introduction", not "# 1 Introduction".`,
    ...(fixed[0] ? { path: [fixed[0]] } : {}),
  }]
}

const QED_TEXT = /\s*(?:∎|□|■|◻|◼|\(QED\)|Q\.E\.D\.|QED\.?)\s*$/u
const QED_TEX = new Set(["\\square", "\\blacksquare", "\\qed", "\\Box", "\\qedsymbol", "\\blacksquare\\!"])

/** The last text-bearing inline of a proof's last paragraph, and its parent's children. */
function lastInline(node: Json): { siblings: unknown[]; index: number } | undefined {
  if (!Array.isArray(node.children) || node.children.length === 0) return undefined
  const children = node.children as unknown[]
  for (let index = children.length - 1; index >= 0; index -= 1) {
    const child = children[index]
    if (!isRecord(child)) continue
    if (typeof child.text === "string") {
      if (child.text.trim() === "" && index > 0) continue
      return { siblings: children, index }
    }
    if (child.type === "inline_equation") return { siblings: children, index }
    if (child.type === "p" || child.type === "li") return lastInline(child)
    return undefined
  }
  return undefined
}

/** A proof prints its own QED mark; drop one the agent typed at the end. */
export function dropManualQed(nodes: readonly unknown[]): Diagnostic[] {
  const fixed: string[] = []
  const visit = (list: readonly unknown[]) => {
    for (const node of list) {
      if (!isRecord(node)) continue
      if (node.type === "theorem" && node.kind === "proof") {
        const last = lastInline(node)
        const inline = last ? last.siblings[last.index] as Json : undefined
        if (inline && typeof inline.text === "string" && QED_TEXT.test(inline.text)) {
          inline.text = inline.text.replace(QED_TEXT, "")
          fixed.push(String(node.id ?? ""))
        } else if (inline?.type === "inline_equation" && QED_TEX.has(String(inline.texExpression ?? "").trim())) {
          last!.siblings.splice(last!.index, 1)
          const before = last!.siblings[last!.index - 1]
          if (isRecord(before) && typeof before.text === "string") before.text = before.text.trimEnd()
          if (last!.siblings.length === 0) last!.siblings.push({ text: "" })
          fixed.push(String(node.id ?? ""))
        }
      }
      if (Array.isArray(node.children)) visit(node.children)
    }
  }
  visit(nodes)
  if (!fixed.length) return []
  return [{
    code: "proof-qed-removed", severity: "info",
    message: `Removed a typed QED mark from ${fixed.length === 1 ? "a proof" : `${fixed.length} proofs`}: ::: {.proof} prints its own.`,
    ...(fixed[0] ? { path: [fixed[0]] } : {}),
  }]
}

/**
 * Authors in an updatePublishing frontMatter patch may name their affiliation, as the YAML front
 * matter does (`{name, affiliation: "Halden Institute"}` or `affiliations: ["A", "B"]`), instead of
 * pointing into `affiliations` by index. Turn names into indexes; a patch already in index form is
 * returned as it is.
 */
export function affiliationsByName(patch: Record<string, unknown>, current: unknown): Record<string, unknown> {
  const authors = Array.isArray(patch.authors) ? patch.authors : undefined
  const named = (author: unknown) => isRecord(author) && (typeof author.affiliation === "string" || (Array.isArray(author.affiliations) && author.affiliations.some((entry) => typeof entry === "string")))
  if (!authors?.some(named)) return patch
  const base = (Array.isArray(patch.affiliations) ? patch.affiliations : Array.isArray(current) ? current : []).filter((entry): entry is string => typeof entry === "string")
  const affiliations: string[] = []
  const indexOf = (name: string) => { const at = affiliations.indexOf(name); if (at >= 0) return at; affiliations.push(name); return affiliations.length - 1 }
  const converted = authors.map((author) => {
    if (!isRecord(author)) return author
    const { affiliation, affiliations: marks, ...rest } = author
    const names = [
      ...(typeof affiliation === "string" ? [affiliation] : []),
      ...(Array.isArray(marks) ? marks.map((entry) => (typeof entry === "number" ? base[entry] : entry)) : []),
    ].filter((name): name is string => typeof name === "string" && name.trim() !== "").map((name) => name.trim())
    return { ...rest, ...(names.length ? { affiliations: names.map(indexOf) } : {}) }
  })
  return { ...patch, authors: converted, affiliations }
}
