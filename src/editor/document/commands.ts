import type { DocumentContent } from "./schema"
import { CONTENT_SCHEMA } from "./schema"
import {
  collectDocumentNodeIds,
  createDocumentNodeId,
  ensureDocumentNodeIds,
  type DocumentNodeIdFactory,
} from "./node-identity"
import { isNodeRecord } from "./node-utils"

export interface DocumentSelection {
  nodeIds: string[]
}

export interface DocumentCommandState {
  content: DocumentContent
  selection: DocumentSelection | null
}

export type InsertNodesCommand = {
  type: "insertNodes"
  nodes: unknown[]
  beforeId?: string
  afterId?: string
  select?: boolean
}

export type ReplaceNodeCommand = {
  type: "replaceNode"
  nodeId: string
  node: unknown
  select?: boolean
}

export type RemoveNodesCommand = {
  type: "removeNodes"
  nodeIds: string[]
}

export type MoveNodesCommand = {
  type: "moveNodes"
  nodeIds: string[]
  beforeId?: string
  afterId?: string
}

export type WrapNodesCommand = {
  type: "wrapNodes" | "wrap"
  nodeIds: string[]
  wrapper: Record<string, unknown>
  select?: boolean
}

export type InsertTableCommand = {
  type: "insertTable"
  rows: number
  columns: number
  beforeId?: string
  afterId?: string
  header?: boolean
  select?: boolean
}

export type SelectNodesCommand = {
  type: "selectNodes"
  nodeIds: string[]
}

export type ClearSelectionCommand = { type: "clearSelection" }

export type DocumentCommand =
  | InsertNodesCommand
  | ReplaceNodeCommand
  | RemoveNodesCommand
  | MoveNodesCommand
  | WrapNodesCommand
  | InsertTableCommand
  | SelectNodesCommand
  | ClearSelectionCommand

export interface ApplyDocumentCommandOptions {
  createId?: DocumentNodeIdFactory
}

export class DocumentCommandError extends Error {
  readonly code = "DOCUMENT_COMMAND_INVALID"

  constructor(message: string) {
    super(message)
    this.name = "DocumentCommandError"
  }
}

function fail(message: string): never {
  throw new DocumentCommandError(message)
}

function topLevelIndex(content: DocumentContent, id: string): number {
  return content.findIndex((node) => node.id === id)
}

function contentIds(content: DocumentContent): Set<string> {
  return new Set(content.map((node) => node.id))
}

function requireIds(content: DocumentContent, ids: string[], operation: string): void {
  if (ids.length === 0) fail(`${operation} requires at least one node ID`)
  if (new Set(ids).size !== ids.length) fail(`${operation} contains duplicate node IDs`)
  const available = contentIds(content)
  if (ids.some((id) => !available.has(id))) fail(`${operation} references a node that was not found`)
}

function validateNextContent(content: unknown): DocumentContent {
  const parsed = CONTENT_SCHEMA.safeParse(content)
  if (!parsed.success) {
    const first = parsed.error.issues[0]
    fail(`Document command produced invalid content${first ? `: ${first.message}` : ""}`)
  }
  if (parsed.data.length === 0) {
    fail("Document command cannot produce empty content")
  }
  return parsed.data
}

interface CommandAnchor {
  beforeId?: string
  afterId?: string
}

function validateAnchor({ beforeId, afterId }: CommandAnchor): void {
  if (beforeId && afterId) fail("Provide beforeId or afterId, not both")
}

function insertionIndex(
  content: DocumentContent,
  { beforeId, afterId }: CommandAnchor,
  missingTargetMessage = "Insertion target node was not found",
): number {
  validateAnchor({ beforeId, afterId })
  const targetId = beforeId ?? afterId
  if (!targetId) return content.length
  const target = topLevelIndex(content, targetId)
  if (target < 0) fail(missingTargetMessage)
  return target + (beforeId ? 0 : 1)
}

function insertAt(content: DocumentContent, nodes: DocumentContent, anchor: CommandAnchor): DocumentContent {
  const index = insertionIndex(content, anchor)
  return [...content.slice(0, index), ...nodes, ...content.slice(index)] as DocumentContent
}

function normalizeInsertedNodes(
  content: DocumentContent,
  nodes: unknown[],
  options: ApplyDocumentCommandOptions,
): DocumentContent {
  if (nodes.length === 0) fail("insertNodes requires a non-empty nodes array")
  const normalized = ensureDocumentNodeIds(nodes, {
    reservedIds: collectDocumentNodeIds(content),
    ...(options.createId ? { createId: options.createId } : {}),
  })
  return validateNextContent(normalized)
}

function selectionForContent(content: DocumentContent, nodeIds: string[]): DocumentSelection {
  requireIds(content, nodeIds, "selectNodes")
  const requested = new Set(nodeIds)
  return { nodeIds: content.filter((node) => requested.has(node.id)).map((node) => node.id) }
}

function reconcileSelection(content: DocumentContent, selection: DocumentSelection | null): DocumentSelection | null {
  if (!selection) return null
  const ids = contentIds(content)
  const nodeIds = selection.nodeIds.filter((id) => ids.has(id))
  return nodeIds.length > 0 ? { nodeIds } : null
}

function commandSelection(select: boolean | undefined, nodeIds: string[]): DocumentSelection | undefined {
  return select ? { nodeIds } : undefined
}

function splitContent(content: DocumentContent, selectedIds: ReadonlySet<string>): {
  selected: DocumentContent
  remaining: DocumentContent
} {
  const selected: DocumentContent[number][] = []
  const remaining: DocumentContent[number][] = []
  for (const node of content) (selectedIds.has(node.id) ? selected : remaining).push(node)
  return { selected: selected as DocumentContent, remaining: remaining as DocumentContent }
}

function withContent(
  state: DocumentCommandState,
  content: DocumentContent,
  selection: DocumentSelection | null | undefined,
): DocumentCommandState {
  const validated = validateNextContent(content)
  return {
    content: validated,
    selection: reconcileSelection(validated, selection === undefined ? state.selection : selection),
  }
}

function applyInsertTable(
  state: DocumentCommandState,
  command: InsertTableCommand,
  options: ApplyDocumentCommandOptions,
): DocumentCommandState {
  const { content } = state
  if (!Number.isInteger(command.rows) || command.rows < 1 || command.rows > 100) fail("insertTable rows must be between 1 and 100")
  if (!Number.isInteger(command.columns) || command.columns < 1 || command.columns > 100) fail("insertTable columns must be between 1 and 100")
  const usedIds = collectDocumentNodeIds(content)
  const createId = options.createId
  const id = () => {
    const value = createDocumentNodeId(usedIds, createId)
    usedIds.add(value)
    return value
  }
  const table = {
    id: id(),
    type: "table",
    children: Array.from({ length: command.rows }, (_, rowIndex) => ({
      id: id(),
      type: "tr",
      children: Array.from({ length: command.columns }, () => ({
        id: id(),
        type: command.header && rowIndex === 0 ? "th" : "td",
        children: [{ id: id(), type: "p", children: [{ text: "" }] }],
      })),
    })),
  }
  const normalized = normalizeInsertedNodes(content, [table], { createId })
  const next = insertAt(content, normalized, command)
  return withContent(state, next, commandSelection(command.select, [table.id]))
}

function applyInsertNodes(
  state: DocumentCommandState,
  command: InsertNodesCommand,
  options: ApplyDocumentCommandOptions,
): DocumentCommandState {
  const nodes = normalizeInsertedNodes(state.content, command.nodes, options)
  return withContent(
    state,
    insertAt(state.content, nodes, command),
    commandSelection(command.select, nodes.map((node) => node.id)),
  )
}

function applyReplaceNode(
  state: DocumentCommandState,
  command: ReplaceNodeCommand,
  options: ApplyDocumentCommandOptions,
): DocumentCommandState {
  const index = topLevelIndex(state.content, command.nodeId)
  if (index < 0) fail("Replacement node was not found")
  if (isNodeRecord(command.node)) {
    const providedId = command.node.id
    if (typeof providedId === "string" && providedId.length > 0 && providedId !== command.nodeId) {
      fail("Replacement node must retain nodeId")
    }
  }
  const reserved = collectDocumentNodeIds(state.content.filter((_node, currentIndex) => currentIndex !== index))
  const normalized = ensureDocumentNodeIds([command.node], {
    reservedIds: reserved,
    ...(options.createId ? { createId: options.createId } : {}),
  })
  const replacement = validateNextContent(normalized)[0]
  if (!replacement) fail("Replacement node is required")
  const next = state.content.map((node, currentIndex) => currentIndex === index
    ? { ...replacement, id: command.nodeId }
    : node) as DocumentContent
  return withContent(state, next, commandSelection(command.select, [command.nodeId]))
}

function applyRemoveNodes(state: DocumentCommandState, command: RemoveNodesCommand): DocumentCommandState {
  requireIds(state.content, command.nodeIds, "removeNodes")
  const removedIds = new Set(command.nodeIds)
  const { remaining } = splitContent(state.content, removedIds)
  return withContent(state, remaining, undefined)
}

function applyMoveNodes(state: DocumentCommandState, command: MoveNodesCommand): DocumentCommandState {
  const { content } = state
  requireIds(content, command.nodeIds, "moveNodes")
  validateAnchor(command)
  const movingIds = new Set(command.nodeIds)
  const targetId = command.beforeId ?? command.afterId
  if (targetId && movingIds.has(targetId)) fail("A move target cannot be moved at the same time")
  if (targetId && !contentIds(content).has(targetId)) fail("Move target node was not found")
  const { selected: moving, remaining } = splitContent(content, movingIds)
  const index = insertionIndex(remaining, command, "Move target node was not found")
  const next = [...remaining.slice(0, index), ...moving, ...remaining.slice(index)] as DocumentContent
  return withContent(state, next, undefined)
}

function applyWrapNodes(
  state: DocumentCommandState,
  command: WrapNodesCommand,
  options: ApplyDocumentCommandOptions,
): DocumentCommandState {
  const { content } = state
  requireIds(content, command.nodeIds, command.type)
  if (!isNodeRecord(command.wrapper) || typeof command.wrapper.type !== "string") fail("wrapNodes requires a wrapper type")
  const selectedIds = new Set(command.nodeIds)
  const firstIndex = content.findIndex((node) => selectedIds.has(node.id))
  const { selected, remaining } = splitContent(content, selectedIds)
  const normalized = ensureDocumentNodeIds([{ ...command.wrapper, children: selected }], {
    reservedIds: collectDocumentNodeIds(remaining),
    ...(options.createId ? { createId: options.createId } : {}),
  })
  const wrapper = validateNextContent(normalized)[0]
  if (!wrapper) fail("wrapNodes requires a wrapper")
  const index = Math.min(firstIndex, remaining.length)
  const next = [...remaining.slice(0, index), wrapper, ...remaining.slice(index)] as DocumentContent
  return withContent(state, next, commandSelection(command.select, [wrapper.id]))
}

function applyCommand(state: DocumentCommandState, command: DocumentCommand, options: ApplyDocumentCommandOptions): DocumentCommandState {
  switch (command.type) {
    case "insertNodes":
      return applyInsertNodes(state, command, options)
    case "replaceNode":
      return applyReplaceNode(state, command, options)
    case "removeNodes":
      return applyRemoveNodes(state, command)
    case "moveNodes":
      return applyMoveNodes(state, command)
    case "wrapNodes":
    case "wrap":
      return applyWrapNodes(state, command, options)
    case "insertTable":
      return applyInsertTable(state, command, options)
    case "selectNodes":
      return { content: state.content, selection: selectionForContent(state.content, command.nodeIds) }
    case "clearSelection":
      return { content: state.content, selection: null }
  }
}

/** Apply a typed command while keeping content and selection in one state. */
export function applyDocumentCommand(
  state: DocumentCommandState,
  command: DocumentCommand,
  options: ApplyDocumentCommandOptions = {},
): DocumentCommandState {
  return applyCommand(state, command, options)
}

/** Content-only adapter for persistence/agent callers that do not track selection. */
export function applyContentCommand(
  content: DocumentContent,
  command: DocumentCommand,
  options: ApplyDocumentCommandOptions = {},
): DocumentContent {
  return applyCommand({ content, selection: null }, command, options).content
}
