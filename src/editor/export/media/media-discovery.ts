import type { Value } from "platejs"
import type { RenderDiagnostic } from "@/lib/compile-errors"

const MAX_MEDIA_COUNT = 100
const MAX_MEDIA_NODES = 10_000
const MAX_MEDIA_DEPTH = 100

export interface DiscoveredMediaNode {
  node: Record<string, unknown>
  path: string
}

export interface MediaDiscoveryResult {
  nodes: DiscoveredMediaNode[]
  diagnostics: RenderDiagnostic[]
  stopped: boolean
}

/**
 * Iteratively discover media nodes and enforce resource limits before any
 * network request, decode, or renderer fan-out begins.
 */
export function discoverMediaNodes(value: Value): MediaDiscoveryResult {
  const pending: Array<{ node: unknown; depth: number; path: string }> = value.map((node, index) => ({
    node,
    depth: 0,
    path: String(index),
  }))
  const nodes: DiscoveredMediaNode[] = []
  const diagnostics: RenderDiagnostic[] = []
  let nodeCount = 0
  let mediaCount = 0

  while (pending.length > 0) {
    const current = pending.pop()!
    nodeCount += 1
    if (nodeCount > MAX_MEDIA_NODES) {
      diagnostics.push({ severity: "error", phase: "assets", message: `The document contains more than ${MAX_MEDIA_NODES} nested nodes; media processing was stopped.` })
      return { nodes, diagnostics, stopped: true }
    }
    if (current.depth > MAX_MEDIA_DEPTH) {
      diagnostics.push({ severity: "error", phase: "assets", message: `The document exceeds the maximum media nesting depth of ${MAX_MEDIA_DEPTH}.` })
      return { nodes, diagnostics, stopped: true }
    }
    if (current.node && typeof current.node === "object") {
      const record = current.node as Record<string, unknown>
      if (record.type === "img" || record.type === "mermaid" || record.type === "drawing") {
        nodes.push({ node: record, path: current.path })
        mediaCount += 1
        if (mediaCount > MAX_MEDIA_COUNT) {
          diagnostics.push({ severity: "error", phase: "assets", blockId: typeof record.id === "string" ? record.id : undefined, message: `The document contains more than ${MAX_MEDIA_COUNT} media assets.` })
          return { nodes, diagnostics, stopped: true }
        }
      }
      if (Array.isArray(record.children)) {
        for (let index = record.children.length - 1; index >= 0; index--) {
          pending.push({ node: record.children[index], depth: current.depth + 1, path: `${current.path}.${index}` })
        }
      }
    }
  }

  return { nodes, diagnostics, stopped: false }
}
