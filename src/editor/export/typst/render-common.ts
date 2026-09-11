import type { TElement } from "platejs"
import { applyBlockFont } from "./settings"
import { isListNode } from "./list-types"
import { isTypstContractType, TYPST_INLINE_TYPES } from "./contract"
import { serializeInline } from "./serialize-text"
import type { TypstRenderContext } from "./types"
import { typstWriter } from "./typst-writer"

const INLINE_NODE_TYPES = new Set<string>(TYPST_INLINE_TYPES)

export function addDiagnostic(ctx: TypstRenderContext, message: string, severity: "warning" | "info" = "warning"): void {
  ctx.diagnostics.push({ severity, message })
}

export function nodeLabel(node: TElement): string {
  const type = (node as Record<string, unknown>).type
  return typeof type === "string" && type ? type : "block"
}

export function visibleFallback(node: TElement, ctx: TypstRenderContext, detail?: string): string {
  const label = detail || `Unsupported ${nodeLabel(node)} block`
  addDiagnostic(ctx, `${label} was rendered as a visible fallback.`)
  const content = ctx.services?.serializeBlockChildren(node, { ...ctx, inContainer: true }) ?? ""
  const caption = captionText((node as Record<string, unknown>).caption, ctx)
  return `#block(
  fill: luma(245),
  stroke: 0.5pt + luma(190),
  inset: 7pt,
  radius: 3pt,
)[
  #text(fill: luma(105), size: 8pt)[${typstWriter.text(label)}]
  ${content ? `\n  ${content.replace(/\n/g, "\n  ")}` : ""}
  ${caption ? `\n  #text(size: 8pt, fill: luma(110))[${caption}]` : ""}
]`
}

export function safeTextSize(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value > 0 && value <= 200) return `${value}pt`
  if (typeof value !== "string") return undefined
  const size = value.trim()
  const match = size.match(/^(\d+(?:\.\d+)?)(pt|px|em|mm|cm|in|%)$/)
  if (!match) return undefined
  if (match[2] === "px") return `${(Number(match[1]) * 0.75).toFixed(2).replace(/\.00$/, "")}pt`
  return size
}

export function hasConfiguredValue(value: unknown): boolean {
  return value !== undefined && value !== null && (typeof value !== "string" || value.trim().length > 0)
}

export function safePositiveNumber(value: unknown, fallback: number): number {
  const number = typeof value === "number" ? value : Number(value)
  return Number.isFinite(number) && number > 0 ? number : fallback
}

export function captionText(value: unknown, ctx: TypstRenderContext): string {
  if (typeof value === "string") return typstWriter.text(value.trim())
  if (Array.isArray(value)) {
    const hasBlockDescendant = value.some((item) => {
      if (!item || typeof item !== "object" || "text" in (item as Record<string, unknown>)) return false
      const type = (item as Record<string, unknown>).type
      return typeof type === "string" && !INLINE_NODE_TYPES.has(type)
    })
    const content = hasBlockDescendant
      ? ctx.services?.serializeBlockSequence(value.filter((item) => item && typeof item === "object") as TElement[], ctx)
      : serializeInlineFallback(value, ctx)
    return (content ?? "").trim()
  }
  if (value && typeof value === "object" && Array.isArray((value as Record<string, unknown>).children)) {
    return captionText((value as Record<string, unknown>).children, ctx)
  }
  return ""
}

function serializeInlineFallback(value: unknown[], ctx: TypstRenderContext): string {
  return serializeInline(value, ctx)
}

export function alignContent(content: string, align?: unknown): string {
  if (typeof align !== "string" || !align || align === "left" || align === "start") return content
  if (align === "justify") {
    return `#block[\n  #set par(justify: true)\n  ${content.replace(/\n/g, "\n  ")}\n]`
  }
  if (align === "center" || align === "right" || align === "end") {
    const target = align === "end" ? "right" : align
    return `#align(${target})[\n  ${content.replace(/\n/g, "\n  ")}\n]`
  }
  return content
}

export function applyBlockStyles(output: string, node: TElement, ctx: TypstRenderContext): string {
  if (!output.trim() || (node as Record<string, unknown>).type === "pagebreak") return output
  const record = node as Record<string, unknown>
  const color = typstWriter.color(record.color)
  const backgroundColor = typstWriter.color(record.backgroundColor)
  const fontSize = safeTextSize(record.fontSize)
  const lineHeight = typeof record.lineHeight === "number" && Number.isFinite(record.lineHeight) && record.lineHeight > 0
    ? record.lineHeight
    : undefined
  const type = typeof record.type === "string" ? record.type : "block"

  if (typeof record.color === "string" && !color) addDiagnostic(ctx, `Invalid color on ${type} was ignored.`)
  if (typeof record.backgroundColor === "string" && !backgroundColor && type !== "callout") {
    addDiagnostic(ctx, `Invalid background color on ${type} was ignored.`)
  }
  if (hasConfiguredValue(record.fontSize) && !fontSize) addDiagnostic(ctx, `Invalid font size on ${type} was ignored.`)
  if (color) output = `#text(fill: rgb("${color}"))[${output}]`
  if (backgroundColor && type !== "callout") output = `#block(fill: rgb("${backgroundColor}"), inset: 2pt)[${output}]`
  if (fontSize) output = `#text(size: ${fontSize})[${output}]`
  if (lineHeight) output = `#block[\n  #set par(leading: ${lineHeight}em)\n  ${output.replace(/\n/g, "\n  ")}\n]`
  const indent = typeof record.indent === "number" && Number.isFinite(record.indent) && record.indent > 0 && !isListNode(node)
    ? Math.min(record.indent, 20) * 1.5
    : undefined
  if (indent) output = `#pad(left: ${indent}em)[${output}]`
  return alignContent(output, record.align)
}

export function applyNodeFont(output: string, node: TElement): string {
  const fontFamily = (node as Record<string, unknown>).fontFamily
  return typeof fontFamily === "string" && fontFamily ? applyBlockFont(output, fontFamily) : output
}

export function contractFallbackDetail(node: TElement): string | undefined {
  const type = (node as Record<string, unknown>).type
  return isTypstContractType(type) ? `Typst contract type ${type} has no renderer` : undefined
}
