import deepEqual from "fast-deep-equal"

import { documentNodeText, isNodeRecord, nodeType } from "./node-utils"

import {
  DOCUMENT_SNAPSHOT_DATA_SCHEMA,
  type DocumentContent,
  type PublishingSettings,
  type VariableDefinition,
} from "./schema"

/** The fields owned by Underleaf outside of the Plate value. */
export type DocumentMetadataField = "title" | "publishing" | "variables"

export type DocumentBlockChangeKind = "added" | "removed" | "modified" | "moved"

export interface DiffTextToken {
  type: "equal" | "added" | "removed"
  text: string
}

export interface InlineTextDiff {
  oldText: string
  newText: string
  tokens: DiffTextToken[]
}

export interface DocumentBlockChange {
  id: string
  kind: DocumentBlockChangeKind
  moved: boolean
  oldIndex?: number
  newIndex?: number
  oldNode?: DocumentContent[number]
  newNode?: DocumentContent[number]
  oldText?: string
  newText?: string
  textDiff?: InlineTextDiff
  sectionHeading?: string
}

export interface DocumentMetadataChange {
  field: DocumentMetadataField
  oldValue: string | PublishingSettings | VariableDefinition[]
  newValue: string | PublishingSettings | VariableDefinition[]
}

export interface DocumentDiffSummary {
  added: number
  removed: number
  modified: number
  moved: number
}

export interface DocumentDiffResult {
  valid: boolean
  error?: string
  changes: DocumentBlockChange[]
  metadataChanges: DocumentMetadataChange[]
  summary: DocumentDiffSummary
  hasChanges: boolean
}

export interface DiffableDocumentData {
  content: unknown
  title: unknown
  publishing: unknown
  variables: unknown
}

const EMPTY_SUMMARY: DocumentDiffSummary = { added: 0, removed: 0, modified: 0, moved: 0 }
const BLOCK_TYPE_LABELS: Readonly<Record<string, string>> = {
  p: "Paragraph",
  h1: "Heading 1",
  h2: "Heading 2",
  h3: "Heading 3",
  h4: "Heading 4",
  h5: "Heading 5",
  h6: "Heading 6",
  code_block: "Code Block",
  blockquote: "Quote",
  callout: "Callout",
  table: "Table",
  tr: "Table Row",
  th: "Table Cell",
  td: "Table Cell",
  ul: "List",
  ol: "List",
  li: "List Item",
  lic: "List Item",
  hr: "Divider",
  img: "Media",
  media_embed: "Media",
  equation: "Math Equation",
  mermaid: "Diagram",
  chart: "Chart",
  barchart: "Chart",
  plot: "Graph",
  terminal: "Terminal",
  bibliography: "Bibliography",
  theorem: "Theorem",
  entry: "Entry",
  pagebreak: "Page Break",
}
const SECTION_HEADING_TYPES = new Set(["h1", "h2", "h3"])
const METADATA_FIELDS = ["title", "publishing", "variables"] as const satisfies readonly DocumentMetadataField[]

function invalidResult(error: string): DocumentDiffResult {
  return {
    valid: false,
    error,
    changes: [],
    metadataChanges: [],
    summary: { ...EMPTY_SUMMARY },
    hasChanges: false,
  }
}

function tokenizeText(text: string): string[] {
  return text.match(/\s+|[^\s]+/g) ?? []
}

/** Human-friendly name for a Plate AST element type. */
export function humanizeBlockType(type?: string): string {
  if (!type) return "Block"
  if (Object.hasOwn(BLOCK_TYPE_LABELS, type)) return BLOCK_TYPE_LABELS[type]
  return type.charAt(0).toUpperCase() + type.slice(1).replace(/_/g, " ")
}

function findNearestHeading(content: DocumentContent, index?: number): string | undefined {
  if (typeof index !== "number" || index < 0) return undefined
  for (let i = index; i >= 0; i--) {
    const node = content[i]
    if (isNodeRecord(node)) {
      const type = nodeType(node)
      if (SECTION_HEADING_TYPES.has(type)) {
        const text = documentNodeText(node).trim()
        if (text) return text
      }
    }
  }
  return undefined
}

/**
 * Produces a small, deterministic word-level diff. Whitespace is retained as
 * a token so the renderer can display the exact text from both versions.
 * Very large text pairs use a bounded replacement diff to avoid quadratic
 * memory growth in the sidebar.
 */
export function diffInlineText(oldText: string, newText: string): InlineTextDiff {
  if (oldText === newText) return { oldText, newText, tokens: oldText ? [{ type: "equal", text: oldText }] : [] }

  const oldTokens = tokenizeText(oldText)
  const newTokens = tokenizeText(newText)
  const maxCells = 250_000
  if (oldTokens.length * newTokens.length > maxCells) {
    return {
      oldText,
      newText,
      tokens: [
        ...(oldText ? [{ type: "removed" as const, text: oldText }] : []),
        ...(newText ? [{ type: "added" as const, text: newText }] : []),
      ],
    }
  }

  const rows = oldTokens.length + 1
  const columns = newTokens.length + 1
  const lcs = Array.from({ length: rows }, () => new Uint32Array(columns))
  for (let oldIndex = oldTokens.length - 1; oldIndex >= 0; oldIndex -= 1) {
    for (let newIndex = newTokens.length - 1; newIndex >= 0; newIndex -= 1) {
      lcs[oldIndex][newIndex] = oldTokens[oldIndex] === newTokens[newIndex]
        ? lcs[oldIndex + 1][newIndex + 1] + 1
        : Math.max(lcs[oldIndex + 1][newIndex], lcs[oldIndex][newIndex + 1])
    }
  }

  const tokens: DiffTextToken[] = []
  const push = (type: DiffTextToken["type"], text: string) => {
    if (!text) return
    const previous = tokens[tokens.length - 1]
    if (previous?.type === type) previous.text += text
    else tokens.push({ type, text })
  }

  let oldIndex = 0
  let newIndex = 0
  while (oldIndex < oldTokens.length || newIndex < newTokens.length) {
    if (oldIndex < oldTokens.length && newIndex < newTokens.length && oldTokens[oldIndex] === newTokens[newIndex]) {
      push("equal", oldTokens[oldIndex])
      oldIndex += 1
      newIndex += 1
    } else if (newIndex < newTokens.length && (oldIndex >= oldTokens.length || lcs[oldIndex][newIndex + 1] >= lcs[oldIndex + 1][newIndex])) {
      push("added", newTokens[newIndex])
      newIndex += 1
    } else {
      push("removed", oldTokens[oldIndex])
      oldIndex += 1
    }
  }

  return { oldText, newText, tokens }
}

function parseDocument(data: DiffableDocumentData, label: string) {
  const parsed = DOCUMENT_SNAPSHOT_DATA_SCHEMA.safeParse(data)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    const error = `${label} is invalid${issue ? `: ${issue.message}` : ""}`
    return { error }
  }
  return { data: parsed.data }
}

/**
 * Compares the live V2 document data to one saved snapshot. Blocks are paired
 * by their stable top-level Plate ids, so inserting a block does not make the
 * remainder of the document appear changed.
 */
export function createDocumentDiff(current: DiffableDocumentData, baseline: DiffableDocumentData): DocumentDiffResult {
  const currentParsed = parseDocument(current, "Current document")
  if ("error" in currentParsed) return invalidResult(currentParsed.error ?? "Current document is invalid")
  const baselineParsed = parseDocument(baseline, "Snapshot")
  if ("error" in baselineParsed) return invalidResult(baselineParsed.error ?? "Snapshot is invalid")

  const currentContent = currentParsed.data.content
  const baselineContent = baselineParsed.data.content
  const baselineById = new Map(baselineContent.map((node, index) => [node.id, { node, index }]))
  const changes: DocumentBlockChange[] = []
  const seen = new Set<string>()

  currentContent.forEach((node, newIndex) => {
    const previous = baselineById.get(node.id)
    const sectionHeading = findNearestHeading(currentContent, newIndex) ?? findNearestHeading(baselineContent, previous?.index)
    if (!previous) {
      changes.push({ id: node.id, kind: "added", moved: false, newIndex, newNode: node, newText: documentNodeText(node), sectionHeading })
      return
    }

    seen.add(node.id)
    const changed = !deepEqual(previous.node, node)
    const moved = previous.index !== newIndex
    if (!changed && !moved) return

    const oldText = documentNodeText(previous.node)
    const newText = documentNodeText(node)
    changes.push({
      id: node.id,
      kind: changed ? "modified" : "moved",
      moved,
      oldIndex: previous.index,
      newIndex,
      oldNode: previous.node,
      newNode: node,
      oldText,
      newText,
      sectionHeading,
      ...(changed && oldText !== newText ? { textDiff: diffInlineText(oldText, newText) } : {}),
    })
  })

  baselineContent.forEach((node, oldIndex) => {
    if (seen.has(node.id)) return
    const sectionHeading = findNearestHeading(baselineContent, oldIndex)
    changes.push({ id: node.id, kind: "removed", moved: false, oldIndex, oldNode: node, oldText: documentNodeText(node), sectionHeading })
  })

  const metadataChanges: DocumentMetadataChange[] = []
  for (const field of METADATA_FIELDS) {
    const oldValue = baselineParsed.data[field]
    const newValue = currentParsed.data[field]
    if (!deepEqual(newValue, oldValue)) metadataChanges.push({ field, oldValue, newValue })
  }

  const summary = changes.reduce<DocumentDiffSummary>((result, change) => {
    if (change.kind !== "moved") result[change.kind] += 1
    if (change.moved) result.moved += 1
    return result
  }, { ...EMPTY_SUMMARY })

  return { valid: true, changes, metadataChanges, summary, hasChanges: changes.length > 0 || metadataChanges.length > 0 }
}
