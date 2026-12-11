import { commentText, escapeLatex, safeHref } from "./escape"
import { LatexContext, isRec, type Rec } from "./context"
import { scanMath, tidyMath } from "./math"
import { serializeCite, serializeRef } from "./refs"

export interface InlineOptions {
  /** Newlines become spaces: table cells, captions, headings. */
  singleLine?: boolean
  /** Footnote texts are collected here and written after the block, because `\footnote` is lost inside tabular and floats. */
  deferFootnotes?: string[]
  /** Set inside a footnote, where further footnotes cannot nest. */
  inFootnote?: boolean
  blockId?: string
}

export interface InlineState { previous: string; math: boolean }

/** Marks with no LaTeX spelling, counted once each in the final diagnostics. */
const UNSUPPORTED_MARKS: Readonly<Record<string, string>> = {
  highlight: "highlighted passage", color: "text colour", backgroundColor: "background colour", fontSize: "font-size override", fontFamily: "font override",
}

function leaf(ctx: LatexContext, node: Rec, state: InlineState, options: InlineOptions): string {
  const text = String(node.text)
  if (text === "") return ""
  ctx.noteUnicode(text)
  let out = escapeLatex(text, { previous: state.previous, singleLine: options.singleLine })
  state.previous = text.slice(-1)
  state.math = false
  if (node.code === true || node.kbd === true) out = `\\texttt{${out}}`
  if (node.subscript === true) out = `\\textsubscript{${out}}`
  if (node.superscript === true) out = `\\textsuperscript{${out}}`
  if (node.bold === true) out = `\\textbf{${out}}`
  if (node.italic === true) out = `\\textit{${out}}`
  if (node.underline === true) { ctx.use("ulem"); out = `\\uline{${out}}` }
  if (node.strikethrough === true) { ctx.use("ulem"); out = `\\sout{${out}}` }
  for (const [key, label] of Object.entries(UNSUPPORTED_MARKS)) if (node[key]) ctx.drop(label)
  return out
}

function inlineMath(ctx: LatexContext, node: Rec, state: InlineState, options: InlineOptions): string {
  const raw = typeof node.texExpression === "string" ? tidyMath(node.texExpression) : ""
  if (!raw) return ""
  const scan = scanMath(raw)
  let out: string
  if (scan.safe) {
    ctx.use(...scan.packages)
    // `$a$$b$` would read as display math.
    out = `${state.math ? "{}" : ""}$${raw.replace(/\n/g, " ")}$`
  } else {
    ctx.warn("latex-math-fallback", `Inline math "${commentText(raw).slice(0, 60)}" was written as text because ${scan.reason}.`, options.blockId)
    out = `\\texttt{${escapeLatex(raw, { singleLine: true })}}`
  }
  state.previous = "$"
  state.math = scan.safe
  return out
}

function footnoteText(ctx: LatexContext, definition: Rec, options: InlineOptions): string {
  const paragraphs = Array.isArray(definition.children) ? definition.children : []
  const parts = paragraphs.map((paragraph) => isRec(paragraph) && Array.isArray(paragraph.children)
    ? serializeInline(ctx, paragraph.children, { ...options, inFootnote: true, deferFootnotes: undefined })
    : "")
  return parts.filter(Boolean).join(" \\par ")
}

function footnote(ctx: LatexContext, node: Rec, options: InlineOptions): string {
  const identifier = typeof node.identifier === "string" ? node.identifier : ""
  const definition = ctx.footnoteDefinitions.get(identifier)
  if (options.inFootnote) {
    ctx.warn("latex-footnote-nested", `Footnote "${commentText(identifier)}" is cited inside another footnote and was dropped.`, options.blockId)
    return ""
  }
  if (!definition) {
    ctx.warn("latex-footnote-undefined", `Footnote "${commentText(identifier)}" has no definition in the document.`, options.blockId)
    return "\\footnote{}"
  }
  const text = footnoteText(ctx, definition, options)
  if (options.deferFootnotes) {
    options.deferFootnotes.push(text)
    return "\\footnotemark{}"
  }
  return `\\footnote{${text}}`
}

function link(ctx: LatexContext, node: Rec, children: string, options: InlineOptions): string {
  const url = typeof node.url === "string" ? safeHref(node.url) : undefined
  if (url === undefined) {
    ctx.warn("latex-link-unsafe", `A link to "${commentText(String(node.url ?? "")).slice(0, 80)}" is not http, https or mailto and was written as plain text.`, options.blockId)
    return children
  }
  ctx.use("hyperref")
  return `\\href{${url}}{${children}}`
}

function element(ctx: LatexContext, node: Rec, state: InlineState, options: InlineOptions): string {
  const type = typeof node.type === "string" ? node.type : ""
  const sub = (): string => serializeInline(ctx, Array.isArray(node.children) ? node.children : [], options, state)
  switch (type) {
    case "a": return link(ctx, node, sub(), options)
    case "inline_equation": return inlineMath(ctx, node, state, options)
    case "footnoteReference": { state.previous = ""; state.math = false; return footnote(ctx, node, options) }
    case "ref": { state.math = false; return serializeRef(ctx, node, options.blockId) }
    case "cite": { state.math = false; return serializeCite(ctx, node, options.blockId) }
    case "date": return escapeLatex(typeof node.date === "string" ? node.date : "", { singleLine: true })
    default: {
      if (Array.isArray(node.children) && node.children.some((child) => isRec(child) && typeof child.text === "string" && child.text !== "")) {
        ctx.warn("latex-inline-flattened", `An inline "${type}" element has no LaTeX form; its text was kept.`, options.blockId, "info")
        return sub()
      }
      ctx.warn("latex-inline-omitted", `An inline "${type}" element has no LaTeX form and was replaced by a visible marker.`, options.blockId)
      return `\\textbf{[UNDERLEAF: inline ${escapeLatex(type, { singleLine: true })} omitted]}`
    }
  }
}

/** Inline children (text leaves and inline elements) as one line of LaTeX. */
export function serializeInline(ctx: LatexContext, children: readonly unknown[], options: InlineOptions = {}, state: InlineState = { previous: "", math: false }): string {
  let out = ""
  for (const child of children) {
    if (!isRec(child)) continue
    out += typeof child.text === "string" ? leaf(ctx, child, state, options) : element(ctx, child, state, options)
  }
  return out
}
