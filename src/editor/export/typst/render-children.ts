import type { TElement } from "platejs"
import { TYPST_INLINE_TYPES } from "./contract"
import { isListNode } from "./list-types"
import type { TypstRenderContext } from "./types"
import { asNode, isRecord } from "./node-types"
import { serializeInline } from "./serialize-text"

const PASSTHROUGH_TYPES = new Set([
  "code_line", "code_syntax", "tr", "table_row", "td", "th", "table_cell", "table_header_cell", "li", "lic",
])
const INLINE_NODE_TYPES = new Set<string>(TYPST_INLINE_TYPES)

/** Serialize block descendants while retaining the Plate tree shape. */
export function serializeBlockChildren(node: TElement, ctx: TypstRenderContext): string {
  const children = Array.isArray(node.children)
    ? node.children.map(asNode).filter((child): child is TElement => Boolean(child))
    : []
  return serializeBlockSequence(children, ctx)
}

export function serializeBlockSequence(children: TElement[], ctx: TypstRenderContext): string {
  const outputs: string[] = []
  for (let index = 0; index < children.length;) {
    const child = children[index]
    const record = child as Record<string, unknown>
    if (typeof record.text === "string") {
      outputs.push(serializeInline([child], ctx))
      index += 1
      continue
    }
    if (isListNode(child)) {
      const cluster = ctx.services?.renderListCluster(children.slice(index), ctx) ?? { output: "", count: 0 }
      outputs.push(cluster.output)
      index += cluster.count
      continue
    }
    const type = typeof record.type === "string" ? record.type : ""
    if (PASSTHROUGH_TYPES.has(type)) {
      outputs.push(serializeBlockChildren(child, ctx))
    } else {
      outputs.push(ctx.services?.renderNode(child, ctx) ?? "")
    }
    index += 1
  }
  return outputs.filter((output) => output.trim()).join("\n\n")
}

export function hasBlockChild(children: unknown[]): boolean {
  return children.some((child) => {
    if (!isRecord(child) || "text" in child) return false
    return typeof child.type === "string" && !INLINE_NODE_TYPES.has(child.type)
  })
}
