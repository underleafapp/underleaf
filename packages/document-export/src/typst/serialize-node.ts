import type { TElement } from "platejs"
import { isTypstContractType } from "./contract"
import { typstNodeRenderers } from "./renderer-registry"
import { applyBlockStyles, applyNodeFont, contractFallbackDetail, nodeLabel, visibleFallback } from "./render-common"
import { isListNode, isSameListRun } from "./list-types"
import { renderListCluster, renderListRun } from "./render-lists"
import { serializeBlockChildren, serializeBlockSequence } from "./render-children"
import type { TypstRenderContext, TypstRenderServices, TypstRenderer } from "./types"

/** Recursive services are kept in one place so renderer modules stay acyclic. */
export const typstRenderServices: TypstRenderServices = {
  renderNode,
  serializeBlockChildren,
  serializeBlockSequence,
  serializeListRun: renderListRun,
  renderListCluster,
}

export function withTypstRenderServices(ctx: TypstRenderContext): TypstRenderContext {
  return ctx.services ? ctx : { ...ctx, services: typstRenderServices }
}

export function renderNode(node: TElement, ctx: TypstRenderContext): string {
  if (!node || typeof node !== "object") return ""
  const renderContext = withTypstRenderServices(ctx)
  const type = (node as Record<string, unknown>).type
  const renderer: TypstRenderer | undefined = typeof type === "string" ? typstNodeRenderers[type] : undefined
  let output: string
  if (renderer) output = renderer(node, renderContext)
  else output = visibleFallback(node, renderContext, contractFallbackDetail(node))
  output = applyBlockStyles(output, node, renderContext)
  return applyNodeFont(output, node)
}

export { isListNode, isSameListRun, nodeLabel, serializeBlockChildren, serializeBlockSequence, renderListRun }
export { renderListRun as serializeListRun }
export { typstNodeRenderers }
export { isTypstContractType }
