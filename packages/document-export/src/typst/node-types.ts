import type { TElement } from "platejs"
import { isNodeRecord } from "../node-utils"

/** A renderer-owned view of an untrusted Plate element. */
export type TypstNode = TElement & Record<string, unknown>

export type NodeWithChildren = TypstNode & { children?: unknown[] }

export type TextBlockNode = TypstNode & {
  type: "p" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6"
  children: unknown[]
}

export type CodeBlockNode = TypstNode & {
  type: "code_block"
  children?: unknown[]
  lang?: unknown
}

export type TableNode = TypstNode & {
  type: "table"
  children?: unknown[]
  colSizes?: unknown[]
  caption?: unknown
  variant?: unknown
}

export type ChartDataset = TypstNode & {
  label?: unknown
  data?: unknown
  color?: unknown
}

export type ChartNode = TypstNode & {
  type: "barchart"
  labels?: unknown
  datasets?: unknown
  title?: unknown
  caption?: unknown
  showValues?: unknown
  showValueLabels?: unknown
  barRadius?: unknown
  barRoundness?: unknown
  chartType?: unknown
  width?: unknown
  align?: unknown
}

export type ImageNode = TypstNode & {
  type: "img" | "mermaid" | "drawing"
  id?: unknown
  url?: unknown
  imageUrl?: unknown
  source?: unknown
  width?: unknown
  align?: unknown
  caption?: unknown
}

export function asTypstNode(node: TElement): TypstNode {
  return node as TypstNode
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return isNodeRecord(value)
}

export function asNode(value: unknown): TElement | undefined {
  return isRecord(value) ? value as TElement : undefined
}
