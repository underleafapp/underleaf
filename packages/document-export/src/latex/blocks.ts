import { isTheoremKind } from "@underleaf/document-core/theorem"
import { commentText, escapeLatex } from "./escape"
import { LatexContext, isRec, type Rec } from "./context"
import { figureBlock } from "./figures"
import { serializeInline } from "./inline"
import { isListItem, serializeList } from "./lists"
import { displayMath, scanMath, tidyMath } from "./math"
import { tableBlock } from "./tables"
import { bibliographyBlock } from "./bibliography"
import { codeBlock } from "./code"

const SECTION_COMMANDS: Readonly<Record<LatexContext["documentClass"], readonly string[]>> = {
  article: ["section", "subsection", "subsubsection", "paragraph", "subparagraph", "subparagraph"],
  report: ["chapter", "section", "subsection", "subsubsection", "paragraph", "subparagraph"],
}
const OMITTED_MEDIA = new Set(["video", "audio", "file", "media_embed"])
const PASSTHROUGH_CONTAINERS: Readonly<Record<string, string>> = {
  toggle: "A collapsible toggle is written as ordinary paragraphs.",
  column_group: "A column layout is written as consecutive blocks.",
  column: "A column layout is written as consecutive blocks.",
}

function idOf(node: Rec): string | undefined {
  return typeof node.id === "string" ? node.id : undefined
}

function childList(node: Rec): readonly unknown[] {
  return Array.isArray(node.children) ? node.children : []
}

function paragraph(ctx: LatexContext, node: Rec): string {
  const text = serializeInline(ctx, childList(node), { blockId: idOf(node) }).trim()
  if (!text) return ""
  if (node.align === "center") return `\\begin{center}\n${text}\n\\end{center}`
  if (node.align === "right") return `\\begin{flushright}\n${text}\n\\end{flushright}`
  return text
}

function heading(ctx: LatexContext, node: Rec): string {
  const level = Number(String(node.type).slice(1))
  const command = SECTION_COMMANDS[ctx.documentClass][level - 1]!
  const id = idOf(node)
  const text = serializeInline(ctx, childList(node), { singleLine: true, blockId: id }).trim()
  const numbered = ctx.numberedHeadings
  const label = numbered && ctx.isReferenced(id) && id ? `\\label{${ctx.label("sec", id)}}` : ""
  return `\\${command}${numbered ? "" : "*"}{${text}}${label}`
}

function equation(ctx: LatexContext, node: Rec): string {
  const id = idOf(node)
  const raw = typeof node.texExpression === "string" ? tidyMath(node.texExpression) : ""
  if (!raw) return ""
  const scan = scanMath(raw)
  if (!scan.safe) {
    ctx.warn("latex-math-fallback", `Equation ${id ?? ""} was written as text because ${scan.reason}.`, id)
    return `% UNDERLEAF: equation ${commentText(id ?? "")} could not be typeset (${commentText(scan.reason ?? "")})\n\\begin{center}\n\\texttt{${escapeLatex(raw)}}\n\\end{center}`
  }
  ctx.use(...scan.packages)
  const referenced = ctx.isReferenced(id)
  const display = displayMath(raw, scan, { numbered: ctx.equationsNumbered || referenced, label: referenced && id ? ctx.label("eq", id) : undefined })
  const caption = serializeInline(ctx, Array.isArray(node.caption) ? node.caption : typeof node.caption === "string" ? [{ text: node.caption }] : [], { singleLine: true, blockId: id }).trim()
  return caption ? `${display.tex}\n\\begin{center}\\small ${caption}\\end{center}` : display.tex
}

function theorem(ctx: LatexContext, node: Rec): string {
  const kind = isTheoremKind(node.kind) ? node.kind : "theorem"
  const id = idOf(node)
  ctx.theoremKinds.add(kind)
  ctx.use("amsthm")
  const title = typeof node.title === "string" && node.title.trim() ? `[${escapeLatex(node.title.trim(), { singleLine: true })}]` : ""
  const label = kind !== "proof" && ctx.isReferenced(id) && id ? `\\label{${ctx.label("thm", id)}}` : ""
  const body = serializeBlocks(ctx, childList(node))
  return `\\begin{${kind}}${title}${label}\n${body}\n\\end{${kind}}`
}

function quote(ctx: LatexContext, node: Rec, note?: string): string {
  if (note) ctx.warn("latex-callout-as-quote", note, idOf(node), "info")
  const body = serializeBlocks(ctx, childList(node))
  return body ? `\\begin{quote}\n${body}\n\\end{quote}` : ""
}

function serializeBlock(ctx: LatexContext, node: Rec): string {
  const type = typeof node.type === "string" ? node.type : ""
  const id = idOf(node)
  if (/^h[1-6]$/.test(type)) return heading(ctx, node)
  switch (type) {
    case "p": return paragraph(ctx, node)
    case "blockquote": return quote(ctx, node)
    case "callout": return quote(ctx, node, `Callout ${id ?? ""} is written as a block quote.`)
    case "hr": return "\\par\\noindent\\rule{\\linewidth}{0.4pt}\\par"
    case "pagebreak": return "\\newpage"
    case "toc": return "\\tableofcontents"
    case "code_block": return codeBlock(ctx, node)
    case "equation": return equation(ctx, node)
    case "img": case "mermaid": case "drawing": case "barchart": return figureBlock(ctx, node)
    case "table": return tableBlock(ctx, node)
    case "theorem": return theorem(ctx, node)
    case "bibliography": return bibliographyBlock(ctx, node)
    case "footnoteDefinition": case "placeholder": case "footnoteInput": return ""
    case "entry": return ctx.omitted(`Record block (${typeof node.kind === "string" ? node.kind : "entry"})`, id, "latex-entry-omitted")
    default:
      if (OMITTED_MEDIA.has(type)) return ctx.omitted(`${type} embed`, id, "latex-media-omitted")
      if (PASSTHROUGH_CONTAINERS[type]) {
        ctx.warn("latex-container-flattened", `${PASSTHROUGH_CONTAINERS[type]} (block ${id ?? "?"})`, id, "info")
        return serializeBlocks(ctx, childList(node))
      }
      return ctx.omitted(`Block of type "${type || "unknown"}"`, id)
  }
}

function plain(node: unknown): string {
  if (!isRec(node)) return ""
  if (typeof node.text === "string") return node.text
  return childList(node).map(plain).join("")
}

/** Sibling blocks as LaTeX separated by blank lines; consecutive list paragraphs become one nested list. */
export function serializeBlocks(ctx: LatexContext, nodes: readonly unknown[]): string {
  const out: string[] = []
  let run: Rec[] = []
  const flush = () => {
    if (run.length > 0) out.push(serializeList(ctx, run))
    run = []
  }
  const blocks = nodes.filter(isRec)
  blocks.forEach((node, index) => {
    if (isListItem(node)) { run.push(node); return }
    flush()
    const next = blocks[index + 1]
    // A "References" heading right before the bibliography block would print twice; the block takes its text as its title.
    if (/^h[1-6]$/.test(String(node.type)) && next && next.type === "bibliography" && ctx.numbering.index.bibliographyHeaded && next.id === ctx.numbering.index.bibliographyId) {
      ctx.bibliographyTitle = plain(node).trim()
      return
    }
    const text = serializeBlock(ctx, node)
    if (text) out.push(text)
  })
  flush()
  return out.join("\n\n")
}
