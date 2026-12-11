import { frontMatterIssues } from "@underleaf/document-core/front-matter"
import { referenceIssues } from "@underleaf/document-core/references"
import { ACADEMIC_AUTHORING_PROFILE } from "@underleaf/document-core/authoring"
import { designIssues } from "@underleaf/document-core/design-policy"
import { RETIRED_ELEMENT_TYPES } from "@underleaf/document-core/node-examples"
import { equationConversionProblem } from "./math-check"

export { equationConversionProblem }

/**
 * Static problems found without rendering. Renders report these exact issues
 * as their `validation` diagnostics and `checkDocument` returns them to
 * agents, so a render and a check can never disagree.
 */
export interface ValidationIssue {
  code: string
  severity: "error" | "warning" | "info"
  message: string
  /** ID of the top-level block that contains the problem. */
  blockId?: string
}

/** Renders put these in job results, which hold at most 1,000 diagnostics. */
export const MAX_VALIDATION_ISSUES = 500

const AVOIDED_TYPES: ReadonlySet<string> = new Set(ACADEMIC_AUTHORING_PROFILE.avoid)

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function nodesOf(content: unknown): Array<{ node: Record<string, unknown>; topId?: string }> {
  const found: Array<{ node: Record<string, unknown>; topId?: string }> = []
  if (!Array.isArray(content)) return found
  for (const top of content) {
    if (!isRecord(top)) continue
    const topId = typeof top.id === "string" ? top.id : undefined
    const pending: Record<string, unknown>[] = [top]
    while (pending.length > 0) {
      const node = pending.pop()!
      found.push({ node, topId })
      if (!Array.isArray(node.children)) continue
      for (let index = node.children.length - 1; index >= 0; index -= 1) {
        const child = node.children[index]
        if (isRecord(child)) pending.push(child)
      }
    }
  }
  return found
}

/**
 * Reference, equation, academic-profile and front matter problems, in a fixed
 * order: references, then equations, then avoided blocks (each in document
 * order), then `publishing.frontMatter`, then design lint.
 */
export function validationIssues(content: unknown, publishing?: { frontMatter?: unknown; headingNumbering?: unknown }): ValidationIssue[] {
  const issues: ValidationIssue[] = referenceIssues(content).map((issue) => ({
    code: issue.code,
    severity: issue.severity,
    message: issue.message,
    ...(issue.blockId ? { blockId: issue.blockId } : {}),
  }))
  const nodes = nodesOf(content)
  // One issue per block and message: forty inline equations with the same
  // unsupported command in a paragraph are one problem to fix, not forty.
  const seen = new Set<string>()
  const addOnce = (issue: ValidationIssue) => {
    const key = `${issue.code}\u0000${issue.blockId ?? ""}\u0000${issue.message}`
    if (seen.has(key)) return
    seen.add(key)
    issues.push(issue)
  }
  for (const { node, topId } of nodes) {
    if ((node.type !== "equation" && node.type !== "inline_equation") || typeof node.texExpression !== "string") continue
    const message = equationConversionProblem(node.texExpression, node.type === "equation")
    if (message) addOnce({ code: "equation-unconvertible", severity: "error", message, ...(topId ? { blockId: topId } : {}) })
  }
  for (const { node, topId } of nodes) {
    if (typeof node.type !== "string") continue
    if (RETIRED_ELEMENT_TYPES.has(node.type)) {
      addOnce({
        code: "block-retired",
        severity: "warning",
        message: `${node.type} blocks are no longer part of Underleaf and don't print. Replace this one with text, a link or a figure.`,
        ...(topId ? { blockId: topId } : {}),
      })
      continue
    }
    if (!AVOIDED_TYPES.has(node.type)) continue
    addOnce({
      code: "block-avoid",
      severity: "info",
      message: `${node.type} blocks print only the file's name. Use paragraphs, lists, figures and tables.`,
      ...(topId ? { blockId: topId } : {}),
    })
  }
  for (const issue of frontMatterIssues(publishing?.frontMatter)) issues.push(issue)
  for (const issue of designIssues(content, publishing)) {
    issues.push({ code: issue.code, severity: issue.severity, message: issue.message, ...(issue.path?.[0] ? { blockId: issue.path[0] } : {}) })
  }
  return issues.slice(0, MAX_VALIDATION_ISSUES)
}
