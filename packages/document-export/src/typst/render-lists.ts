import type { TElement } from "platejs"
import { isSameListRun, isListNode } from "./list-types"
import { hasBlockChild } from "./render-children"
import { serializeInline } from "./serialize-text"
import type { TypstRenderContext } from "./types"
import { typstWriter } from "./typst-writer"

const UNORDERED_LIST_STYLES = new Set([
  "disc", "bullet", "circle", "square", "disclosure-open", "disclosure-closed", "none", "todo",
])
const ORDERED_LIST_STYLES = new Set([
  "decimal", "number", "lower-alpha", "upper-alpha", "lower-roman", "upper-roman", "lower-greek", "decimal-leading-zero",
])

function listMarker(style: string): string {
  switch (style) {
    case "none": return "none"
    case "circle": return "◦"
    case "square": return "▪"
    case "disclosure-open": return "▾"
    case "disclosure-closed": return "▸"
    case "todo": return "☐"
    default: return "•"
  }
}

function listNumbering(style: string, ctx: TypstRenderContext): string {
  switch (style) {
    case "lower-alpha": return "a."
    case "upper-alpha": return "A."
    case "lower-roman": return "i."
    case "upper-roman": return "I."
    case "lower-greek":
      ctx.diagnostics.push({ severity: "info", message: "Greek list numbering is not supported in Typst numbering patterns; falling back to decimal numbering." })
      return "1."
    case "decimal-leading-zero": return "01."
    default: return "1."
  }
}

function listItemContent(node: TElement, ctx: TypstRenderContext): string {
  const children = Array.isArray(node.children) ? node.children : []
  const content = hasBlockChild(children)
    ? ctx.services?.serializeBlockChildren(node, ctx) ?? ""
    : serializeInline(children, ctx)
  const record = node as Record<string, unknown>
  const style = typeof record.listStyleType === "string" ? record.listStyleType : "disc"
  const checked = style === "todo" ? (record.checked === true ? "☑ " : "☐ ") : ""
  const body = content || "#text(fill: luma(115))[Empty list item]"
  return `${checked}${style === "todo" && record.checked === true ? `#text(fill: luma(120))[#strike[${body}]]` : body}`
}

function renderListGroup(nodes: TElement[], ctx: TypstRenderContext, contents: string[]): string {
  const first = nodes[0] as Record<string, unknown>
  const rawStyle = typeof first.listStyleType === "string" ? first.listStyleType : "disc"
  const style = UNORDERED_LIST_STYLES.has(rawStyle) || ORDERED_LIST_STYLES.has(rawStyle) ? rawStyle : "disc"
  if (style !== rawStyle) ctx.diagnostics.push({ severity: "warning", message: `Unknown list style ${rawStyle}; using a bullet list.` })
  const indent = Math.max(0, Number(first.indent) || 0)
  const options = [`indent: ${Math.max(1, 1.2 + indent * 1.2)}em`]
  const isUnordered = UNORDERED_LIST_STYLES.has(style) || style === "bullet"
  const items = nodes.map((node, index) => `[${contents[index] ?? listItemContent(node, ctx)}]`)
  if (isUnordered) {
    options.push(`marker: ${style === "todo" || style === "none" ? "none" : `[${listMarker(style)}]`}`)
    return `#list(${[...options, ...items].join(", ")})`
  }
  options.push(`numbering: "${typstWriter.string(listNumbering(style, ctx))}"`)
  const start = Number(first.listRestart ?? first.listStart)
  if (Number.isInteger(start) && start > 0) options.push(`start: ${start}`)
  return `#enum(${[...options, ...items].join(", ")})`
}

export type ListClusterResult = { output: string; count: number }

export function renderListCluster(nodes: TElement[], ctx: TypstRenderContext): ListClusterResult {
  if (nodes.length === 0 || !isListNode(nodes[0])) return { output: "", count: 0 }
  const firstRecord = nodes[0] as Record<string, unknown>
  const firstLevel = Math.max(0, Number(firstRecord.indent) || 0)
  const firstStyle = String(firstRecord.listStyleType ?? "disc")
  const group: TElement[] = []
  const nestedByItem: Array<string | undefined> = []
  let index = 0
  while (index < nodes.length) {
    const node = nodes[index]
    const record = node as Record<string, unknown>
    const level = Math.max(0, Number(record.indent) || 0)
    if (!isListNode(node) || level < firstLevel || level > firstLevel) break
    if (group.length > 0 && (!isSameListRun(group[0], node) || record.listRestart !== undefined)) break
    if (group.length === 0 && String(record.listStyleType ?? "disc") !== firstStyle) break
    group.push(node)
    nestedByItem.push(undefined)
    index += 1
    if (index < nodes.length) {
      const nextRecord = nodes[index] as Record<string, unknown>
      const nextLevel = Math.max(0, Number(nextRecord.indent) || 0)
      if (nextLevel > firstLevel) {
        const nested = renderListCluster(nodes.slice(index), ctx)
        if (nested.count > 0) {
          nestedByItem[nestedByItem.length - 1] = nested.output
          index += nested.count
        }
      }
    }
  }
  const renderedNodes = group.map((node, itemIndex) => {
    const nested = nestedByItem[itemIndex]
    const content = listItemContent(node, ctx)
    return nested ? `${content}\n${nested.replace(/\n/g, "\n  ")}` : content
  })
  return { output: renderListGroup(group, ctx, renderedNodes), count: index }
}

export function renderListRun(nodes: TElement[], ctx: TypstRenderContext): string {
  const outputs: string[] = []
  let index = 0
  while (index < nodes.length) {
    const cluster = renderListCluster(nodes.slice(index), ctx)
    if (cluster.count === 0) break
    outputs.push(cluster.output)
    index += cluster.count
  }
  return outputs.join("\n\n")
}

export { isListNode, isSameListRun }
