import type { TElement } from "platejs"
import { documentNodeText as textOf } from '../node-utils'
import { splitEquationTag } from "./equation-tag"
import { resolveCalloutEmoji, resolveCalloutId } from "../callout-icons"
import { convertLatexMathSafely, serializeInline } from "./serialize-text"
import { CALLOUT_VARIANTS, normalizeCalloutVariant } from "./contract"
import { applyBlockStyles, addDiagnostic, captionText, visibleFallback } from "./render-common"
import { renderListRun } from "./render-lists"
import type { TypstRenderContext } from "./types"
import { typstWriter } from "./typst-writer"
import { renderCalloutIconSvg } from "./callout-icon"
import { widthCheck } from "./layout-probes"
import { isReferenced, referenceLabel } from "./render-references"
import { unknownMathIdentifiers } from "./math-identifiers"
import { convertLatexToTypstMath } from "./markdown-math"

const DIVIDER_STYLES = new Map<string, { thickness: string; dash?: string }>([
  ["line", { thickness: "0.5pt" }],
  ["dashed", { thickness: "0.5pt", dash: "dashed" }],
  ["dotted", { thickness: "0.5pt", dash: "dotted" }],
  ["thick", { thickness: "1.5pt" }],
])

export function renderParagraph(node: TElement, ctx: TypstRenderContext): string {
  const record = node as Record<string, unknown>
  const inline = serializeInline(Array.isArray(record.children) ? record.children : [], ctx)
  if (typeof record.listStyleType === "string" && record.listStyleType) return renderListRun([node], ctx)
  return inline
}

export function renderHeading(node: TElement, ctx: TypstRenderContext): string {
  const record = node as Record<string, unknown>
  const inline = serializeInline(Array.isArray(record.children) ? record.children : [], ctx)
  const match = typeof record.type === "string" ? /^h([1-6])$/.exec(record.type) : null
  const level = match ? Number(match[1]) : 6
  return `${"=".repeat(level)} ${inline}${referenceLabel(node, ctx)}`
}

export function renderBlockquote(node: TElement, ctx: TypstRenderContext): string {
  const inner = ctx.services?.serializeBlockChildren(node, { ...ctx, inContainer: true }) || `#text(fill: luma(115))[Empty quote]`
  return `#block(
  fill: luma(248),
  inset: (x: 12pt, y: 8pt),
  stroke: (left: 2.5pt + rgb("#3b82f6")),
  radius: (right: 4pt),
)[\n  ${inner.replace(/\n/g, "\n  ")}\n]`
}

export function renderHr(node: TElement, ctx: TypstRenderContext): string {
  const record = node as Record<string, unknown>
  const variant = typeof record.variant === "string" ? record.variant : typeof record.style === "string" ? record.style : "line"
  if (variant === "spacer" || variant === "space" || variant === "invisible") return `#v(1em)`
  const style = DIVIDER_STYLES.get(variant)
  if (!style) {
    if (variant !== "") addDiagnostic(ctx, `Unknown divider style ${variant}; using line.`)
    return `#line(length: 100%, stroke: 0.5pt + luma(180))`
  }
  const dash = style.dash ? `, dash: "${style.dash}"` : ""
  return `#line(length: 100%, stroke: (paint: luma(180), thickness: ${style.thickness}${dash}))`
}

export function renderCodeBlock(node: TElement, ctx: TypstRenderContext): string {
  const record = node as Record<string, unknown>
  const lang = typeof record.lang === "string" ? record.lang.replace(/[^A-Za-z0-9_+#.-]/g, "") : ""
  const lines: string[] = []
  if (Array.isArray(record.children)) {
    for (const child of record.children) {
      const childRecord = child as Record<string, unknown>
      if ((childRecord.type === "code_line" || childRecord.type === "code_syntax") && Array.isArray(childRecord.children)) {
        lines.push(childRecord.children.map(textOf).join(""))
      } else if (typeof childRecord.text === "string") {
        lines.push(childRecord.text)
      }
    }
  }
  const rawCode = typstWriter.raw(lines.join("\n"))
  let longestRun = 0
  for (const match of rawCode.matchAll(/`+/g)) longestRun = Math.max(longestRun, match[0].length)
  const fence = "`".repeat(Math.max(3, longestRun + 1))
  if (!rawCode && !Array.isArray(record.children)) addDiagnostic(ctx, "Code block has no readable content.")
  return `${fence}${lang}\n${rawCode}\n${fence}`
}

export function renderEquation(node: TElement, ctx: TypstRenderContext): string {
  const record = node as Record<string, unknown>
  const tex = typeof record.texExpression === "string" ? record.texExpression : ""
  if (!tex.trim()) {
    addDiagnostic(ctx, "Empty equation rendered as a visible placeholder.")
    return `#text(fill: luma(115))[Empty equation]`
  }
  const tagged = splitEquationTag(tex)
  const converted = convertLatexMathSafely(tagged.source)
  const blockId = typeof record.id === "string" ? record.id : undefined
  if (!converted) {
    const unknown = unknownMathIdentifiers(convertLatexToTypstMath(tagged.source))
    const detail = unknown.length ? ` Unsupported commands: ${unknown.slice(0, 5).map((name) => `\\${name}`).join(", ")}.` : ""
    ctx.diagnostics.push({ severity: "error", phase: "validation", ...(blockId ? { blockId } : {}), message: `Equation LaTeX could not be converted to Typst math, so the PDF shows the raw source.${detail} Rewrite the expression with supported commands.` })
    return typstWriter.text(tex)
  }
  const caption = captionText(record.caption, ctx)
  const math = converted.includes("//") ? `$ ${converted}\n$` : `$ ${converted} $`
  const numberedByDefault = ctx.options.publishing?.equationNumbering !== false
  const label = referenceLabel(node, ctx)
  let equation: string
  if (tagged.tag !== undefined) {
    // \tag replaces the number and, as in LaTeX, does not advance the counter.
    equation = `#math.equation(block: true, numbering: (..nums) => [${typstWriter.text(tagged.bare ? tagged.tag : `(${tagged.tag})`)}], ${math})${label}`
    if (numberedByDefault) equation += `\n#counter(math.equation).update(n => n - 1)`
  } else if (!numberedByDefault && isReferenced(node, ctx)) {
    // Referencing needs a number even when numbering is off document-wide.
    equation = `#math.equation(block: true, numbering: "(1)", ${math})${label}`
  } else {
    equation = `${math}${label}`
  }
  const numbered = tagged.tag !== undefined || numberedByDefault || label !== ""
  // Display math wider than the column is LaTeX's overfull hbox; report it.
  const check = blockId ? `${widthCheck(blockId, "equation", math, numbered ? "3em" : undefined)}\n` : ""
  return caption
    ? `${check}${equation}\n#align(center)[#text(size: 0.9em)[${caption}]]`
    : `${check}${equation}`
}

export function renderCallout(node: TElement, ctx: TypstRenderContext): string {
  const record = node as Record<string, unknown>
  const variantName = typeof record.variant === "string" ? record.variant : "note"
  const variant = normalizeCalloutVariant(variantName)
  if (variantName !== variant && variantName !== "danger") addDiagnostic(ctx, `Unknown callout variant ${variantName}; using note.`)
  const palette = CALLOUT_VARIANTS[variant]
  const customBackground = typstWriter.color(record.backgroundColor)
  const fill = customBackground ?? palette.fill
  if (record.backgroundColor && !customBackground) addDiagnostic(ctx, "Invalid callout background color was ignored.")
  const iconId = resolveCalloutId(record.icon)
  const iconAlt = `${resolveCalloutEmoji(record.icon)} ${iconId} callout icon`
  const iconSvg = renderCalloutIconSvg(record.icon, palette.accent)
  const icon = `#image(bytes("${typstWriter.string(iconSvg)}"), format: "svg", width: 14pt, alt: "${typstWriter.string(iconAlt)}")`
  const inner = ctx.services?.serializeBlockChildren(node, { ...ctx, inContainer: true }) || `#text(fill: luma(115))[Empty callout]`
  return `#block(
  fill: rgb("${fill}"),
  stroke: (left: 3pt + rgb("${palette.accent}"), rest: 0.5pt + rgb("${fill}")),
  inset: 10pt,
  radius: 6pt,
)[
  #grid(
    columns: (auto, 1fr),
    gutter: 8pt,
    [${icon}],
    [${inner.replace(/\n/g, "\n    ")}]
  )
]`
}

export function renderToc(node: TElement): string {
  const title = (node as Record<string, unknown>).title
  return `#outline(title: [${typstWriter.text(typeof title === "string" ? title : "Table of Contents")}])`
}

export function renderPageBreak(_node: TElement, ctx: TypstRenderContext): string {
  if (ctx.inColumns) return "#colbreak()"
  if (ctx.inContainer) {
    addDiagnostic(ctx, "Page breaks are not allowed inside containers; ignored.")
    return ""
  }
  return `#pagebreak()`
}

export function renderPassthroughNode(node: TElement, ctx: TypstRenderContext): string {
  return ctx.services?.serializeBlockChildren(node, ctx) ?? ""
}

export function renderFootnoteDefinition(): string {
  return ""
}

export function renderFootnoteInput(node: TElement, ctx: TypstRenderContext): string {
  return visibleFallback(node, ctx, "Footnote input unavailable in PDF")
}

export { applyBlockStyles, visibleFallback }
