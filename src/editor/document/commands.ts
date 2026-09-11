import type { DocumentContent } from "./schema"
import { CONTENT_SCHEMA } from "./schema"
import {
  collectDocumentNodeIds,
  createDocumentNodeId,
  ensureDocumentNodeIds,
  type DocumentNodeIdFactory,
} from "./node-identity"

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

function requireIds(content: DocumentContent, ids: string[], operation: string): void {
  if (ids.length === 0) fail(`${operation} requires at least one node ID`)
  if (new Set(ids).size !== ids.length) fail(`${operation} contains duplicate node IDs`)
  if (ids.some((id) => !content.some((node) => node.id === id))) fail(`${operation} references a node that was not found`)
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

function insertAt(
  content: DocumentContent,
  nodes: DocumentContent,
  beforeId?: string,
  afterId?: string,
): DocumentContent {
  if (beforeId && afterId) fail("Provide beforeId or afterId, not both")
  let index = content.length
  if (beforeId || afterId) {
    const target = topLevelIndex(content, beforeId ?? afterId!)
    if (target < 0) fail("Insertion target node was not found")
    index = beforeId ? target : target + 1
  }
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
  const ids = new Set(content.map((node) => node.id))
  const nodeIds = selection.nodeIds.filter((id) => ids.has(id))
  return nodeIds.length > 0 ? { nodeIds } : null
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
  const next = insertAt(content, normalized, command.beforeId, command.afterId)
  return withContent(state, next, command.select ? { nodeIds: [table.id] } : undefined)
}

function applyCommand(state: DocumentCommandState, command: DocumentCommand, options: ApplyDocumentCommandOptions): DocumentCommandState {
  const { content } = state
  switch (command.type) {
    case "insertNodes": {
      const nodes = normalizeInsertedNodes(content, command.nodes, options)
      const next = insertAt(content, nodes, command.beforeId, command.afterId)
      return withContent(state, next, command.select ? { nodeIds: nodes.map((node) => node.id) } : undefined)
    }
    case "replaceNode": {
      const index = topLevelIndex(content, command.nodeId)
      if (index < 0) fail("Replacement node was not found")
      if (command.node && typeof command.node === "object" && !Array.isArray(command.node)) {
        const providedId = (command.node as { id?: unknown }).id
        if (typeof providedId === "string" && providedId.length > 0 && providedId !== command.nodeId) fail("Replacement node must retain nodeId")
      }
      const reserved = collectDocumentNodeIds(content.filter((_node, currentIndex) => currentIndex !== index))
      const normalized = ensureDocumentNodeIds([command.node], {
        reservedIds: reserved,
        ...(options.createId ? { createId: options.createId } : {}),
      })
      const replacement = validateNextContent(normalized)[0]
      if (!replacement) fail("Replacement node is required")
      const next = content.map((node, currentIndex) => currentIndex === index ? { ...replacement, id: command.nodeId } : node) as DocumentContent
      const validated = validateNextContent(next)
      return withContent(state, validated, command.select ? { nodeIds: [command.nodeId] } : undefined)
    }
    case "removeNodes": {
      requireIds(content, command.nodeIds, "removeNodes")
      const ids = new Set(command.nodeIds)
      return withContent(state, content.filter((node) => !ids.has(node.id)) as DocumentContent, undefined)
    }
    case "moveNodes": {
      requireIds(content, command.nodeIds, "moveNodes")
      if (command.beforeId && command.afterId) fail("Provide beforeId or afterId, not both")
      const movingIds = new Set(command.nodeIds)
      const targetId = command.beforeId ?? command.afterId
      if (targetId && movingIds.has(targetId)) fail("A move target cannot be moved at the same time")
      if (targetId && topLevelIndex(content, targetId) < 0) fail("Move target node was not found")
      const moving = content.filter((node) => movingIds.has(node.id))
      const remaining = content.filter((node) => !movingIds.has(node.id))
      let index = remaining.length
      if (targetId) {
        const target = topLevelIndex(remaining, targetId)
        index = target + (command.beforeId ? 0 : 1)
      }
      return withContent(state, [...remaining.slice(0, index), ...moving, ...remaining.slice(index)] as DocumentContent, undefined)
    }
    case "wrapNodes":
    case "wrap": {
      requireIds(content, command.nodeIds, command.type)
      if (!command.wrapper || typeof command.wrapper.type !== "string") fail("wrapNodes requires a wrapper type")
      const selectedIds = new Set(command.nodeIds)
      const selected = content.filter((node) => selectedIds.has(node.id))
      const remaining = content.filter((node) => !selectedIds.has(node.id))
      const firstIndex = content.findIndex((node) => selectedIds.has(node.id))
      const reserved = collectDocumentNodeIds(remaining)
      const wrapper = ensureDocumentNodeIds([{ ...command.wrapper, children: selected }], {
        reservedIds: reserved,
        ...(options.createId ? { createId: options.createId } : {}),
      })
      const wrapperNode = validateNextContent(wrapper)[0]
      if (!wrapperNode) fail("wrapNodes requires a wrapper")
      const insertIndex = Math.min(firstIndex, remaining.length)
      const next = [...remaining.slice(0, insertIndex), wrapperNode, ...remaining.slice(insertIndex)] as DocumentContent
      return withContent(state, validateNextContent(next), command.select ? { nodeIds: [wrapperNode.id] } : undefined)
    }
    case "insertTable":
      return applyInsertTable(state, command, options)
    case "selectNodes":
      return { content, selection: selectionForContent(content, command.nodeIds) }
    case "clearSelection":
      return { content, selection: null }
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
