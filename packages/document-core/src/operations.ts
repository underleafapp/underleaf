import { z } from "zod"
import { withCompiledShapes } from "./drawing-shapes"
import { styleIssues } from "./theme"
import {
  CONTENT_SCHEMA,
  DOCUMENT_SNAPSHOT_DATA_SCHEMA,
  PUBLISHING_SCHEMA,
  VARIABLE_SCHEMA,
  type DocumentContent,
  type PublishingSettings,
  type VariableDefinition,
} from "./schema"
import {
  applyExtendedNativeOperation,
  generateExtendedNativeOperation,
  isExtendedNativeOperation,
  type ExtendedNativeDocumentOperation,
} from "./extended-operations"
import { EXTENDED_OPERATION_ARGUMENT_SCHEMAS } from "./extended-operations"
import {
  IMPORT_BIBTEX_ARGUMENT_SCHEMA,
  applyImportBibtex,
  generateImportBibtex,
  type ImportBibtexOperation,
  type NativeOperationDiagnostic,
} from "./bibliography-operations"
import {
  MARKDOWN_OPERATION_ARGUMENT_SCHEMAS,
  MARKDOWN_OPERATION_KEYS,
  isMarkdownOperationName,
  type MarkdownOperationName,
} from "./markdown-operations"
import { withSyncedTitle } from "./title-sync"
import {
  indexNativeElements,
  isElementReplacement,
  isStructuralElementType,
  removeNestedElements,
  replaceNestedElement,
} from "./native-elements"

/** Native content and metadata state accepted by document operation tools. */
export interface NativeDocumentState {
  content: DocumentContent
  title: string
  publishing: PublishingSettings
  variables: VariableDefinition[]
}

export type NativeDocumentOperation =
  | { type: "replaceDocumentState"; state: NativeDocumentState }
  | { type: "insertNodes"; nodes: DocumentContent; beforeId?: string; afterId?: string }
  | { type: "replaceNode"; nodeId: string; node: DocumentContent[number] }
  | { type: "replaceElement"; nodeId: string; node: DocumentContent[number] }
  | { type: "removeNodes"; nodeIds: string[] }
  | { type: "removeElements"; nodeIds: string[] }
  | { type: "moveNodes"; nodeIds: string[]; beforeId?: string; afterId?: string }
  | { type: "setTitle"; title: string }
  | { type: "setPublishing"; publishing: PublishingSettings }
  | { type: "setVariables"; variables: VariableDefinition[] }
  | ImportBibtexOperation
  | ExtendedNativeDocumentOperation

export type { NativeOperationDiagnostic }

export type NativeDocumentOperationName = NativeDocumentOperation["type"] | MarkdownOperationName

export type NativeOperationResult =
  | { success: true; operation: NativeDocumentOperation; diagnostics?: NativeOperationDiagnostic[] }
  | { success: false; error: string }

export type NativeApplyResult =
  | { success: true; state: NativeDocumentState }
  | { success: false; error: string }

export type NativeBatchResult =
  | { success: true; state: NativeDocumentState; operations: NativeDocumentOperation[]; diagnostics: NativeOperationDiagnostic[] }
  | { success: false; error: string; failedIndex?: number }

const MEDIA_NODE_TYPES = new Set(["img", "video", "audio", "file", "media_embed", "image"])
const OPERATION_KEYS: Record<NativeDocumentOperationName, readonly string[]> = {
  ...MARKDOWN_OPERATION_KEYS,
  replaceDocumentState: ["state"],
  insertNodes: ["nodes", "beforeId", "afterId"],
  replaceNode: ["nodeId", "node"],
  replaceElement: ["nodeId", "node"],
  removeNodes: ["nodeIds"],
  removeElements: ["nodeIds"],
  moveNodes: ["nodeIds", "beforeId", "afterId"],
  setTitle: ["title"],
  setPublishing: ["publishing"],
  setVariables: ["variables"],
  importBibtex: ["bibtex", "bibliographyId", "onConflict"],
  setText: ["nodeId", "path", "text"],
  setTextMarks: ["nodeId", "path", "marks"],
  setElementProperties: ["nodeId", "properties", "unset"],
  wrapTextInLink: ["nodeId", "path", "start", "end", "linkId", "url", "target"],
  unwrapLink: ["linkId"],
  setTableCellContent: ["tableId", "rowIndex", "cellIndex", "content"],
  insertTableRow: ["tableId", "index", "row"],
  removeTableRow: ["tableId", "rowId"],
  insertTableColumn: ["tableId", "index", "cells"],
  removeTableColumn: ["tableId", "index"],
}

const NODE_ID_SCHEMA = z.string().trim().min(1).max(256)
const RECURSIVE_ELEMENT_LIMIT = 100
const ANCHOR_ARGUMENT_SHAPE = {
  beforeId: NODE_ID_SCHEMA.optional(),
  afterId: NODE_ID_SCHEMA.optional(),
}

function nativeContentArgumentSchema(minimum: number, maximum: number) {
  return z.array(z.unknown()).min(minimum).max(maximum).superRefine((nodes, context) => {
    const parsed = CONTENT_SCHEMA.safeParse(nodes)
    if (!parsed.success) {
      for (const issue of parsed.error.issues) context.addIssue({ code: "custom", path: issue.path, message: issue.message })
    }
  })
}

const BASE_OPERATION_ARGUMENT_SCHEMAS = {
  replaceDocumentState: z.object({ state: DOCUMENT_SNAPSHOT_DATA_SCHEMA }).strict(),
  insertNodes: z.object({ nodes: nativeContentArgumentSchema(1, 100), ...ANCHOR_ARGUMENT_SHAPE }).strict(),
  replaceNode: z.object({ nodeId: NODE_ID_SCHEMA, node: z.unknown() }).strict(),
  replaceElement: z.object({ nodeId: NODE_ID_SCHEMA, node: z.unknown() }).strict(),
  removeNodes: z.object({ nodeIds: z.array(NODE_ID_SCHEMA).min(1).max(100).refine((ids) => new Set(ids).size === ids.length, "removeNodes contains duplicate node IDs") }).strict(),
  removeElements: z.object({ nodeIds: z.array(NODE_ID_SCHEMA).min(1).max(RECURSIVE_ELEMENT_LIMIT).refine((ids) => new Set(ids).size === ids.length, "removeElements contains duplicate node IDs") }).strict(),
  moveNodes: z.object({ nodeIds: z.array(NODE_ID_SCHEMA).min(1).max(100).refine((ids) => new Set(ids).size === ids.length, "moveNodes contains duplicate node IDs"), ...ANCHOR_ARGUMENT_SHAPE }).strict(),
  setTitle: z.object({ title: z.string().max(500) }).strict(),
  // `headingNumbering: null` (or `false` / `"none"`) turns the numbering off (JSON cannot carry `undefined`); it is never stored.
  setPublishing: z.object({ publishing: PUBLISHING_SCHEMA.extend({ headingNumbering: z.union([PUBLISHING_SCHEMA.shape.headingNumbering.unwrap(), z.null(), z.literal(false), z.literal("none")]).optional() }) }).strict(),
  setVariables: z.object({
    variables: z.array(VARIABLE_SCHEMA).max(200).superRefine((variables, context) => {
      const keys = new Set<string>()
      for (const [index, variable] of variables.entries()) {
        if (keys.has(variable.key)) context.addIssue({ code: "custom", path: [index, "key"], message: "Variable keys must be unique" })
        keys.add(variable.key)
      }
    }),
  }).strict(),
  importBibtex: IMPORT_BIBTEX_ARGUMENT_SCHEMA,
} as const

/** Shared strict argument validation for the pure native operation interpreter and registry. */
export const NATIVE_DOCUMENT_OPERATION_ARGUMENT_SCHEMAS = {
  ...BASE_OPERATION_ARGUMENT_SCHEMAS,
  ...EXTENDED_OPERATION_ARGUMENT_SCHEMAS,
  ...MARKDOWN_OPERATION_ARGUMENT_SCHEMAS,
} satisfies Record<NativeDocumentOperationName, z.ZodType>

export const NATIVE_DOCUMENT_OPERATION_NAMES = Object.keys(NATIVE_DOCUMENT_OPERATION_ARGUMENT_SCHEMAS) as NativeDocumentOperationName[]

function objectRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

function normalizeNativeNode(node: unknown): unknown {
  return normalizeMediaCaption(compileNestedDrawings(node))
}

/** Drawings carry agent shapes as their source; rebuild the strokes they produce at any depth. */
function compileNestedDrawings(node: unknown): unknown {
  const record = objectRecord(node)
  if (!record) return node
  if (record.type === "drawing") return withCompiledShapes(record)
  if (!Array.isArray(record.children) || !record.children.some((child) => objectRecord(child)?.children)) return node
  return { ...record, children: record.children.map(compileNestedDrawings) }
}

function normalizeMediaCaption(node: unknown): unknown {
  const record = objectRecord(node)
  if (!record || typeof record.type !== "string" || !MEDIA_NODE_TYPES.has(record.type)) return node
  const caption = record.caption
  if (typeof caption === "string") {
    const trimmed = caption.trim()
    const { caption: _caption, ...rest } = record
    return trimmed ? { ...rest, caption: [{ text: trimmed }] } : rest
  }
  if (Array.isArray(caption) && caption.length === 0) {
    const { caption: _caption, ...rest } = record
    return rest
  }
  return node
}

function contentError(value: unknown): string | null {
  const parsed = CONTENT_SCHEMA.safeParse(value)
  return parsed.success ? null : parsed.error.issues[0]?.message ?? "Invalid Plate document content"
}

/** Validate all native content and metadata, including recursive stable IDs. */
export function validateNativeDocumentState(value: unknown):
  | { success: true; state: NativeDocumentState }
  | { success: false; error: string } {
  const parsed = DOCUMENT_SNAPSHOT_DATA_SCHEMA.safeParse(value)
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid V2 document state" }
  const keys = new Set<string>()
  for (const variable of parsed.data.variables) {
    if (keys.has(variable.key)) return { success: false, error: `Duplicate variable key: ${variable.key}` }
    keys.add(variable.key)
  }
  return { success: true, state: parsed.data }
}

function topLevelIds(content: DocumentContent): Set<string> {
  return new Set(content.map((node) => node.id))
}

function isDocumentEmpty(content: DocumentContent): boolean {
  if (content.length === 0) return true
  if (content.length !== 1 || content[0].type !== "p") return false
  const children = content[0].children
  const onlyChild = children[0]
  return children.length === 0 || (
    children.length === 1 && !!onlyChild && typeof onlyChild === "object" &&
    "text" in onlyChild && (onlyChild as { text?: unknown }).text === ""
  )
}

function stringIds(value: unknown): string[] | null {
  return Array.isArray(value) && value.every((id) => typeof id === "string" && id.length > 0)
    ? value
    : null
}

function operationAnchor(args: Record<string, unknown>): { beforeId?: string; afterId?: string } | null {
  if (args.beforeId !== undefined && (typeof args.beforeId !== "string" || args.beforeId.length === 0)) return null
  if (args.afterId !== undefined && (typeof args.afterId !== "string" || args.afterId.length === 0)) return null
  if (args.beforeId && args.afterId) return null
  return {
    ...(typeof args.beforeId === "string" ? { beforeId: args.beforeId } : {}),
    ...(typeof args.afterId === "string" ? { afterId: args.afterId } : {}),
  }
}

function anchorTarget(anchor: { beforeId?: string; afterId?: string }): string | undefined {
  return anchor.beforeId ?? anchor.afterId
}

function rejected(error: string): NativeOperationResult {
  return { success: false, error }
}

function operationName(name: string): name is NativeDocumentOperationName {
  return Object.hasOwn(OPERATION_KEYS, name)
}

/** Parse a native content/metadata operation without mutating its source state. */
export function generateNativeDocumentOperation(
  name: string,
  rawArgs: Record<string, unknown>,
  state: NativeDocumentState,
): NativeOperationResult {
  if (!operationName(name)) return rejected(`Unsupported document operation: ${name}`)
  if (isMarkdownOperationName(name)) {
    return rejected(`${name} is expanded into native operations before it is applied; this runtime has no Markdown codec`)
  }
  if (isExtendedNativeOperation({ type: name })) {
    const extended = generateExtendedNativeOperation(name, rawArgs, state)
    return extended ?? rejected(`Unsupported document operation: ${name}`)
  }
  if (name === "importBibtex") return generateImportBibtex(rawArgs, state)
  let cleared: string[] = []
  if (name === "setPublishing" && rawArgs.publishing && typeof rawArgs.publishing === "object") {
    // Theme and style get their own messages: they list what is allowed instead of a schema path.
    const requested = rawArgs.publishing as Record<string, unknown>
    const issues = styleIssues(requested.theme, requested.style)
    if (issues.length > 0) return rejected(issues.map((issue) => issue.message).join(" "))
    // null removes a setting (JSON cannot carry undefined); headingNumbering has its own handling below.
    cleared = Object.keys(requested).filter((key) => requested[key] === null && key !== "headingNumbering")
    if (cleared.length > 0) rawArgs = { ...rawArgs, publishing: Object.fromEntries(Object.entries(requested).filter(([key]) => !cleared.includes(key))) }
  }
  const parsedArguments = NATIVE_DOCUMENT_OPERATION_ARGUMENT_SCHEMAS[name].safeParse(rawArgs)
  if (!parsedArguments.success) {
    const issue = parsedArguments.error.issues[0]
    // Nested publishing problems (frontMatter.authors.0.orcid) need their field named to be actionable.
    const where = name === "setPublishing" && issue && issue.path.length > 1 ? `${issue.path.join(".")}: ` : ""
    // Agents often pass the settings themselves; say which operation merges them instead.
    if (name === "setPublishing" && !Object.hasOwn(rawArgs, "publishing")) {
      return rejected("setPublishing replaces every publishing setting and takes {publishing: {...}}; to change only some settings, use updatePublishing with those fields, e.g. {headingNumbering: \"1\"}")
    }
    return rejected(`${where}${issue?.message ?? `Invalid ${name} operation`}`)
  }
  const args = parsedArguments.data as Record<string, unknown>

  switch (name) {
    case "replaceDocumentState": {
      const validated = validateNativeDocumentState(args.state)
      return validated.success
        ? { success: true, operation: { type: "replaceDocumentState", state: validated.state } }
        : rejected(validated.error)
    }
    case "insertNodes": {
      if (!Array.isArray(args.nodes) || args.nodes.length === 0) return rejected("insertNodes requires a non-empty nodes array")
      const normalized = args.nodes.map(normalizeNativeNode)
      const nodeError = normalized.map((node) => contentError([node])).find(Boolean)
      if (nodeError) return rejected(nodeError)
      const nodes = normalized as DocumentContent
      const ids = nodes.map((node) => node.id)
      const currentIds = topLevelIds(state.content)
      if (new Set(ids).size !== ids.length || ids.some((id) => currentIds.has(id))) {
        return rejected("insertNodes contains duplicate or already-used node IDs")
      }
      const anchor = operationAnchor(args)
      if (!anchor) return rejected("Choose one valid beforeId or afterId")
      const target = anchorTarget(anchor)
      if (target && !currentIds.has(target)) return rejected("Insertion target node was not found")
      return { success: true, operation: { type: "insertNodes", nodes, ...anchor } }
    }
    case "replaceNode": {
      const nodeId = typeof args.nodeId === "string" ? args.nodeId : ""
      if (!nodeId || !objectRecord(args.node) || (args.node as { id?: unknown }).id !== nodeId) {
        return rejected("Replacement node must retain nodeId")
      }
      const node = normalizeNativeNode(args.node)
      const nodeError = contentError([node])
      if (nodeError) return rejected(nodeError)
      if (!state.content.some((candidate) => candidate.id === nodeId)) return rejected("Replacement node was not found")
      return { success: true, operation: { type: "replaceNode", nodeId, node: node as DocumentContent[number] } }
    }
    case "replaceElement": {
      const nodeId = typeof args.nodeId === "string" ? args.nodeId : ""
      const elements = indexNativeElements(state.content)
      const existing = elements.get(nodeId)
      if (!nodeId || !isElementReplacement(args.node, nodeId, existing)) {
        return rejected("Replacement element must retain its stable ID and native type")
      }
      const node = normalizeNativeNode(args.node)
      const nodeError = contentError([node])
      if (nodeError) return rejected(nodeError)
      return { success: true, operation: { type: "replaceElement", nodeId, node: node as DocumentContent[number] } }
    }
    case "removeNodes": {
      const nodeIds = stringIds(args.nodeIds)
      if (!nodeIds?.length) return rejected("removeNodes requires nodeIds")
      if (new Set(nodeIds).size !== nodeIds.length) return rejected("removeNodes contains duplicate node IDs")
      const currentIds = topLevelIds(state.content)
      if (nodeIds.some((id) => !currentIds.has(id))) return rejected("A node to remove was not found")
      return { success: true, operation: { type: "removeNodes", nodeIds: [...nodeIds] } }
    }
    case "removeElements": {
      const nodeIds = stringIds(args.nodeIds)
      if (!nodeIds?.length) return rejected("removeElements requires element IDs")
      const selected = new Set(nodeIds)
      const elements = indexNativeElements(state.content)
      for (const id of nodeIds) {
        const element = elements.get(id)
        if (!element) return rejected("An element to remove was not found")
        if (isStructuralElementType(element.type)) {
          return rejected(`Structural ${element.type} elements must be edited with their dedicated table or layout operations`)
        }
        if (element.ancestors.some((ancestor) => selected.has(ancestor))) {
          return rejected("removeElements cannot include both an element and one of its descendants")
        }
      }
      return { success: true, operation: { type: "removeElements", nodeIds: [...nodeIds] } }
    }
    case "moveNodes": {
      const nodeIds = stringIds(args.nodeIds)
      const anchor = operationAnchor(args)
      if (!nodeIds?.length || !anchor) return rejected("moveNodes requires nodeIds and one optional target")
      if (new Set(nodeIds).size !== nodeIds.length) return rejected("moveNodes contains duplicate node IDs")
      const ids = topLevelIds(state.content)
      if (nodeIds.some((id) => !ids.has(id)) || (anchor.beforeId && !ids.has(anchor.beforeId)) || (anchor.afterId && !ids.has(anchor.afterId))) {
        return rejected("A move node or target was not found")
      }
      const target = anchorTarget(anchor)
      if (target && nodeIds.includes(target)) return rejected("A move target cannot be moved at the same time")
      return { success: true, operation: { type: "moveNodes", nodeIds: [...nodeIds], ...anchor } }
    }
    case "setTitle":
      return typeof args.title === "string" && args.title.length <= 500
        ? { success: true, operation: { type: "setTitle", title: args.title } }
        : rejected("Title must be a string of at most 500 characters")
    case "setPublishing": {
      const { headingNumbering, ...requested } = args.publishing as Record<string, unknown>
      const numberingOff = headingNumbering === null || headingNumbering === false || headingNumbering === "none"
      const parsed = PUBLISHING_SCHEMA.safeParse(numberingOff ? requested : args.publishing)
      if (!parsed.success) return rejected("Invalid publishing settings")
      const merged: PublishingSettings = { ...state.publishing, ...parsed.data }
      if (numberingOff) delete merged.headingNumbering
      for (const key of cleared) delete (merged as Record<string, unknown>)[key]
      return { success: true, operation: { type: "setPublishing", publishing: merged } }
    }
    case "setVariables": {
      const variables = args.variables as VariableDefinition[]
      return { success: true, operation: { type: "setVariables", variables } }
    }
    default: {
      return rejected(`Unsupported document operation: ${name}`)
    }
  }
}

function insertionIndex(content: DocumentContent, anchor: { beforeId?: string; afterId?: string }): number | null {
  const target = anchorTarget(anchor)
  if (!target) return content.length
  const targetIndex = content.findIndex((node) => node.id === target)
  return targetIndex < 0 ? null : targetIndex + (anchor.afterId ? 1 : 0)
}

function insertAt(content: DocumentContent, nodes: DocumentContent, index: number): DocumentContent {
  return [...content.slice(0, index), ...nodes, ...content.slice(index)]
}

function applyContentOperation(content: DocumentContent, operation: Extract<NativeDocumentOperation, { type: "insertNodes" | "replaceNode" | "replaceElement" | "removeNodes" | "removeElements" | "moveNodes" }>): DocumentContent | null {
  const currentIds = topLevelIds(content)
  switch (operation.type) {
    case "insertNodes": {
      const index = insertionIndex(content, operation)
      return index === null ? null : insertAt(content, operation.nodes, index)
    }
    case "replaceNode":
      return currentIds.has(operation.nodeId)
        ? content.map((node) => node.id === operation.nodeId ? operation.node : node)
        : null
    case "replaceElement": {
      const result = replaceNestedElement(content, operation.nodeId, operation.node)
      return result.changed ? result.nodes as DocumentContent : null
    }
    case "removeNodes": {
      if (operation.nodeIds.some((id) => !currentIds.has(id))) return null
      const removed = new Set(operation.nodeIds)
      return content.filter((node) => !removed.has(node.id))
    }
    case "removeElements": {
      const elements = indexNativeElements(content)
      if (operation.nodeIds.some((id) => !elements.has(id))) return null
      return removeNestedElements(content, new Set(operation.nodeIds)) as DocumentContent
    }
    case "moveNodes": {
      const movingIds = new Set(operation.nodeIds)
      const target = anchorTarget(operation)
      if (operation.nodeIds.some((id) => !currentIds.has(id)) || (target && (!currentIds.has(target) || movingIds.has(target)))) return null
      const moving = content.filter((node) => movingIds.has(node.id))
      const remaining = content.filter((node) => !movingIds.has(node.id))
      const index = insertionIndex(remaining, operation)
      return index === null ? null : insertAt(remaining, moving, index)
    }
  }
}

function nextDocumentState(state: NativeDocumentState, operation: NativeDocumentOperation): NativeDocumentState | null {
  switch (operation.type) {
    case "replaceDocumentState": return operation.state
    case "setTitle": return withSyncedTitle({ ...state, title: operation.title }, "title")
    case "setPublishing": return withSyncedTitle({ ...state, publishing: operation.publishing }, "frontMatter", state)
    case "setVariables": return { ...state, variables: operation.variables }
    case "importBibtex": return applyImportBibtex(state, operation)
    default: {
      if (isExtendedNativeOperation(operation)) return applyExtendedNativeOperation(state, operation)
      const content = applyContentOperation(state.content, operation)
      return content ? { ...state, content } : null
    }
  }
}

/** Apply one operation through the canonical V2 validation boundary. */
export function applyNativeDocumentOperation(
  state: NativeDocumentState,
  operation: NativeDocumentOperation,
): NativeApplyResult {
  const next = nextDocumentState(state, operation)
  if (!next) return { success: false, error: "Operation target was not found" }
  const validated = validateNativeDocumentState(next)
  return validated.success ? { success: true, state: validated.state } : { success: false, error: validated.error }
}

/**
 * Validate and apply every operation against a private working state. A failed
 * operation returns no state, so callers can commit the returned batch once.
 */
export function applyNativeDocumentOperations(
  state: NativeDocumentState,
  operations: readonly { name: string; args: Record<string, unknown> }[],
): NativeBatchResult {
  const initial = validateNativeDocumentState(state)
  if (!initial.success) return { success: false, error: initial.error }
  let working = initial.state
  const parsedOperations: NativeDocumentOperation[] = []
  const diagnostics: NativeOperationDiagnostic[] = []
  for (let index = 0; index < operations.length; index += 1) {
    const input = operations[index]
    const generated = generateNativeDocumentOperation(input.name, input.args, working)
    if (!generated.success) return { success: false, error: generated.error, failedIndex: index }
    const applied = applyNativeDocumentOperation(working, generated.operation)
    if (!applied.success) return { success: false, error: applied.error, failedIndex: index }
    working = applied.state
    parsedOperations.push(generated.operation)
    if (generated.diagnostics) diagnostics.push(...generated.diagnostics)
  }
  return { success: true, state: working, operations: parsedOperations, diagnostics }
}

export function isNativeDocumentEmpty(content: DocumentContent): boolean {
  return isDocumentEmpty(content)
}
