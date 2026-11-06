import { z } from "zod"
import { CONTENT_SCHEMA, NATIVE_ELEMENT_EDITABLE_PROPERTY_SCHEMAS } from "./schema"
import type { DocumentContent } from "./schema"
import type { NativeDocumentState } from "./operations"
import { drawingShapeIssues, isShapeStroke, withCompiledShapes } from "./drawing-shapes"

const NODE_ID = z.string().trim().min(1).max(256)
const CHILD_PATH = z.array(z.number().int().nonnegative()).min(1).max(64)
const TEXT_SCHEMA = z.string().max(1_000_000)
const MARK_VALUE_SCHEMA = z.union([z.boolean(), z.string().max(256), z.null()])
const MARKS_SCHEMA = z.record(z.string().trim().min(1).max(64), MARK_VALUE_SCHEMA)
const CONTENT_NODES_SCHEMA = z.array(z.unknown()).max(10_000)

export type ExtendedNativeDocumentOperation =
  | { type: "setText"; nodeId: string; path: number[]; text: string }
  | { type: "setTextMarks"; nodeId: string; path: number[]; marks: Record<string, boolean | string | null> }
  | { type: "setElementProperties"; nodeId: string; properties: Record<string, unknown>; unset: string[] }
  | { type: "wrapTextInLink"; nodeId: string; path: number[]; start: number; end: number; linkId: string; url: string; target?: "_self" | "_blank" }
  | { type: "unwrapLink"; linkId: string }
  | { type: "setTableCellContent"; tableId: string; rowIndex: number; cellIndex: number; content: unknown[] }
  | { type: "insertTableRow"; tableId: string; index: number; row: unknown }
  | { type: "removeTableRow"; tableId: string; rowId: string }
  | { type: "insertTableColumn"; tableId: string; index: number; cells: unknown[] }
  | { type: "removeTableColumn"; tableId: string; index: number }

type ExtendedName = ExtendedNativeDocumentOperation["type"]
type ExtendedOperationResult =
  | { success: true; operation: ExtendedNativeDocumentOperation }
  | { success: false; error: string }

const OPERATION_ARGUMENT_SCHEMAS = {
  setText: z.object({ nodeId: NODE_ID, path: CHILD_PATH, text: TEXT_SCHEMA }).strict(),
  setTextMarks: z.object({ nodeId: NODE_ID, path: CHILD_PATH, marks: MARKS_SCHEMA }).strict(),
  setElementProperties: z.object({
    nodeId: NODE_ID,
    properties: z.record(z.string().trim().min(1).max(64), z.unknown()).default({}),
    unset: z.array(z.string().trim().min(1).max(64)).default([]),
  }).strict(),
  wrapTextInLink: z.object({
    nodeId: NODE_ID, path: CHILD_PATH,
    start: z.number().int().nonnegative(), end: z.number().int().positive(),
    linkId: NODE_ID, url: z.string().trim().min(1).max(4096), target: z.enum(["_self", "_blank"]).optional(),
  }).strict(),
  unwrapLink: z.object({ linkId: NODE_ID }).strict(),
  setTableCellContent: z.object({
    tableId: NODE_ID,
    rowIndex: z.number().int().nonnegative(), cellIndex: z.number().int().nonnegative(),
    content: CONTENT_NODES_SCHEMA,
  }).strict(),
  insertTableRow: z.object({ tableId: NODE_ID, index: z.number().int().nonnegative(), row: z.unknown() }).strict(),
  removeTableRow: z.object({ tableId: NODE_ID, rowId: NODE_ID }).strict(),
  insertTableColumn: z.object({ tableId: NODE_ID, index: z.number().int().nonnegative(), cells: CONTENT_NODES_SCHEMA }).strict(),
  removeTableColumn: z.object({ tableId: NODE_ID, index: z.number().int().nonnegative() }).strict(),
}

const EXTENDED_NAMES = new Set<string>(Object.keys(OPERATION_ARGUMENT_SCHEMAS))
const ROW_TYPES = new Set(["tr", "table_row"])
const CELL_TYPES = new Set(["td", "th", "table_cell", "table_header_cell"])
const TEXT_MARK_ALLOWED = new Set(["bold", "italic", "underline", "strikethrough", "code", "subscript", "superscript", "color", "backgroundColor", "fontFamily", "fontSize"])

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

function findNode(nodes: readonly unknown[], id: string): Record<string, unknown> | null {
  const stack = [...nodes].reverse()
  while (stack.length) {
    const record = asRecord(stack.pop())
    if (!record) continue
    if (record.id === id) return record
    if (Array.isArray(record.children)) stack.push(...[...record.children].reverse())
  }
  return null
}

function findTable(state: NativeDocumentState, id: string): Record<string, unknown> | null {
  const table = findNode(state.content, id)
  return table?.type === "table" ? table : null
}

function childPathTarget(root: Record<string, unknown>, path: readonly number[]): { parent: unknown[]; index: number; value: unknown } | null {
  let current: Record<string, unknown> = root
  for (let depth = 0; depth < path.length; depth += 1) {
    const children = current.children
    const index = path[depth]
    if (!Array.isArray(children) || index === undefined || index >= children.length) return null
    const value: unknown = children[index]
    if (depth === path.length - 1) return { parent: children, index, value }
    const child = asRecord(value)
    if (!child) return null
    current = child
  }
  return null
}

function safeDocumentUrl(value: unknown, allowMailLinks: boolean): boolean {
  if (typeof value !== "string" || !value.trim() || value.length > 4096) return false
  const normalized = value.trim()
  if (/^(?:blob|javascript|data):/i.test(normalized) || /[\u0000-\u001f\u007f]/.test(normalized)) return false
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(normalized)?.[1]?.toLowerCase()
  if (!scheme) return true
  return scheme === "http" || scheme === "https" || (allowMailLinks && (scheme === "mailto" || scheme === "tel"))
}

function validCrop(value: unknown): boolean {
  const crop = asRecord(value)
  if (!crop || Object.keys(crop).some((key) => !["x", "y", "width", "height"].includes(key))) return false
  const values = [crop.x, crop.y, crop.width, crop.height]
  if (!values.every((entry) => typeof entry === "number" && Number.isFinite(entry))) return false
  const [x, y, width, height] = values as number[]
  return x >= 0 && y >= 0 && width > 0 && height > 0 && x + width <= 1 && y + height <= 1
}

function fieldValueIsValid(nodeType: string, field: string, value: unknown): boolean {
  const schema = NATIVE_ELEMENT_EDITABLE_PROPERTY_SCHEMAS[nodeType]?.[field]
  if (!schema?.safeParse(value).success) return false
  switch (field) {
    case "crop": return validCrop(value)
    case "url": case "href":
      return safeDocumentUrl(value, nodeType === "a")
    case "imageUrl":
      return safeDocumentUrl(value, false)
    default: return true
  }
}

function hasStableIds(value: unknown): boolean {
  const stack = [value]
  while (stack.length) {
    const record = asRecord(stack.pop())
    if (!record) continue
    if (typeof record.type === "string" && Array.isArray(record.children)) {
      if (typeof record.id !== "string" || !record.id.trim()) return false
      stack.push(...record.children)
    }
  }
  return true
}

function tableRows(table: Record<string, unknown>): Record<string, unknown>[] | null {
  if (!Array.isArray(table.children)) return null
  const rows = table.children.map(asRecord)
  if (rows.some((row) => !row || !ROW_TYPES.has(String(row.type)) || !Array.isArray(row.children))) return null
  const parsed = rows as Record<string, unknown>[]
  if (parsed.some((row) => (row.children as unknown[]).some((cell) => !CELL_TYPES.has(String(asRecord(cell)?.type))))) return null
  return parsed
}

function hasMergedCells(rows: readonly Record<string, unknown>[]): boolean {
  return rows.some((row) => (row.children as unknown[]).some((value) => {
    const cell = asRecord(value)
    return !!cell && (Number(cell.rowSpan ?? 1) > 1 || Number(cell.colSpan ?? 1) > 1)
  }))
}

function tableColumnCount(rows: readonly Record<string, unknown>[]): number | null {
  if (!rows.length) return 0
  const counts = rows.map((row) => (row.children as unknown[]).length)
  return counts.every((count) => count === counts[0]) ? counts[0] ?? 0 : null
}

function validateExtendedOperation(operation: ExtendedNativeDocumentOperation, state: NativeDocumentState): string | null {
  switch (operation.type) {
    case "setText":
    case "setTextMarks": {
      const root = findNode(state.content, operation.nodeId)
      const target = root ? childPathTarget(root, operation.path) : null
      const text = asRecord(target?.value)
      if (!target || !text || typeof text.text !== "string" || text.type !== undefined || text.children !== undefined) return "The text leaf was not found"
      if (operation.type === "setTextMarks" && Object.keys(operation.marks).some((key) => !TEXT_MARK_ALLOWED.has(key))) return "A mark name is not supported by the native editor"
      return null
    }
    case "setElementProperties": {
      const node = findNode(state.content, operation.nodeId)
      if (!node || typeof node.type !== "string") return "The element was not found"
      const allowed = NATIVE_ELEMENT_EDITABLE_PROPERTY_SCHEMAS[node.type]
      if (!allowed) return `Element properties are not editable for ${node.type}`
      if (!Object.keys(operation.properties).length && !operation.unset.length) return "Provide at least one property to set or unset"
      if (operation.unset.some((field) => !Object.hasOwn(allowed, field))) return `A property cannot be unset for ${node.type}`
      if (Object.keys(operation.properties).some((field) => !Object.hasOwn(allowed, field))) return `A property is not supported for ${node.type}`
      if (node.type === "drawing" && Object.hasOwn(operation.properties, "shapes")) {
        const issue = drawingShapeIssues(operation.properties.shapes)[0]
        if (issue) return issue
      }
      if (Object.entries(operation.properties).some(([field, value]) => !fieldValueIsValid(node.type as string, field, value))) return "A property value is invalid for the native editor"
      if (operation.unset.some((field) => Object.hasOwn(operation.properties, field))) return "A property cannot be set and unset in the same operation"
      return null
    }
    case "wrapTextInLink": {
      const root = findNode(state.content, operation.nodeId)
      const target = root ? childPathTarget(root, operation.path) : null
      const leaf = asRecord(target?.value)
      if (!target || !leaf || typeof leaf.text !== "string" || leaf.type !== undefined || leaf.children !== undefined) return "The text leaf was not found"
      if (operation.start >= operation.end || operation.end > leaf.text.length) return "The link selection must be a non-empty range within the text leaf"
      if (!safeDocumentUrl(operation.url, true)) return "The link URL must use a safe web or mail link"
      if (findNode(state.content, operation.linkId)) return "The new link ID is already in use"
      return null
    }
    case "unwrapLink": {
      const link = findNode(state.content, operation.linkId)
      if (!link || link.type !== "a" || !Array.isArray(link.children)) return "The link element was not found"
      return null
    }
    case "setTableCellContent": {
      const table = findTable(state, operation.tableId)
      const rows = table ? tableRows(table) : null
      const row = rows?.[operation.rowIndex]
      const cells = row?.children as unknown[] | undefined
      const cell = asRecord(cells?.[operation.cellIndex])
      return cell ? null : "The table cell was not found"
    }
    case "insertTableRow": {
      const table = findTable(state, operation.tableId)
      const rows = table ? tableRows(table) : null
      const row = asRecord(operation.row)
      if (!rows || !row || !ROW_TYPES.has(String(row.type)) || !Array.isArray(row.children)) return "The target table or inserted row is invalid"
      if (operation.index > rows.length) return "The table row index is outside the table"
      if (!hasStableIds(row)) return "Every inserted element must include its stable ID"
      if (hasMergedCells(rows)) return "Row edits for tables with merged cells are not supported"
      const width = tableColumnCount(rows)
      if (width === null || row.children.length !== width || row.children.some((cell) => !CELL_TYPES.has(String(asRecord(cell)?.type)))) return "The inserted row must match the table's current cell count and structure"
      return null
    }
    case "removeTableRow": {
      const table = findTable(state, operation.tableId)
      const rows = table ? tableRows(table) : null
      return rows?.some((row) => row.id === operation.rowId) ? null : "The table row was not found"
    }
    case "insertTableColumn": {
      const table = findTable(state, operation.tableId)
      const rows = table ? tableRows(table) : null
      if (!rows) return "The target table is invalid"
      if (hasMergedCells(rows)) return "Column edits for tables with merged cells are not supported"
      const width = tableColumnCount(rows)
      if (width === null || operation.index > width || operation.cells.length !== rows.length) return "A new column requires one cell for every structurally consistent table row"
      if (!operation.cells.every((cell) => hasStableIds(cell) && CELL_TYPES.has(String(asRecord(cell)?.type)))) return "Every inserted table cell must have a canonical type and stable IDs"
      return null
    }
    case "removeTableColumn": {
      const table = findTable(state, operation.tableId)
      const rows = table ? tableRows(table) : null
      if (!rows) return "The target table is invalid"
      if (hasMergedCells(rows)) return "Column edits for tables with merged cells are not supported"
      const width = tableColumnCount(rows)
      return width !== null && operation.index < width ? null : "The table column was not found"
    }
  }
}

export function isExtendedNativeOperation(operation: { type: string }): operation is ExtendedNativeDocumentOperation {
  return EXTENDED_NAMES.has(operation.type)
}

export function generateExtendedNativeOperation(name: string, args: Record<string, unknown>, state: NativeDocumentState): ExtendedOperationResult | null {
  if (!EXTENDED_NAMES.has(name)) return null
  const schema = OPERATION_ARGUMENT_SCHEMAS[name as ExtendedName]
  const parsed = schema.safeParse(args)
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? `Invalid ${name} operation` }
  const operation = { type: name, ...parsed.data } as ExtendedNativeDocumentOperation
  const issue = validateExtendedOperation(operation, state)
  return issue ? { success: false, error: issue } : { success: true, operation }
}

function rewriteNode(nodes: unknown[], id: string, update: (node: Record<string, unknown>) => boolean): boolean {
  for (let index = 0; index < nodes.length; index += 1) {
    const node = asRecord(nodes[index])
    if (!node) continue
    if (node.id === id && update(node)) return true
    if (Array.isArray(node.children) && rewriteNode(node.children, id, update)) return true
  }
  return false
}

function applyTextLeaf(state: NativeDocumentState, nodeId: string, path: readonly number[], update: (leaf: Record<string, unknown>, siblings: unknown[], index: number) => void): boolean {
  return rewriteNode(state.content as unknown[], nodeId, (root) => {
    const target = childPathTarget(root, path)
    const leaf = asRecord(target?.value)
    if (!target || !leaf || typeof leaf.text !== "string" || leaf.type !== undefined || leaf.children !== undefined) return false
    update(leaf, target.parent, target.index)
    return true
  })
}

function linkSegments(leaf: Record<string, unknown>, start: number, end: number, linkId: string, url: string, target?: "_self" | "_blank"): unknown[] {
  const text = leaf.text as string
  const { id: originalId, ...marks } = leaf
  const make = (part: string, keepId: boolean) => ({ ...marks, ...(keepId && typeof originalId === "string" ? { id: originalId } : {}), text: part })
  const segments: unknown[] = []
  let keepId = true
  if (start > 0) { segments.push(make(text.slice(0, start), keepId)); keepId = false }
  const selected = make(text.slice(start, end), keepId)
  keepId = false
  segments.push({ id: linkId, type: "a", url, ...(target ? { target } : {}), children: [selected] })
  if (end < text.length) segments.push(make(text.slice(end), keepId))
  return segments
}

function unwrapLink(nodes: unknown[], id: string): boolean {
  for (let index = 0; index < nodes.length; index += 1) {
    const node = asRecord(nodes[index])
    if (!node) continue
    if (node.id === id && node.type === "a" && Array.isArray(node.children)) {
      nodes.splice(index, 1, ...node.children)
      return true
    }
    if (Array.isArray(node.children) && unwrapLink(node.children, id)) return true
  }
  return false
}

export function applyExtendedNativeOperation(state: NativeDocumentState, operation: ExtendedNativeDocumentOperation): NativeDocumentState | null {
  const working: NativeDocumentState = {
    ...state,
    content: JSON.parse(JSON.stringify(state.content)) as DocumentContent,
    variables: state.variables.map((variable) => ({ ...variable })),
    publishing: { ...state.publishing },
  }

  switch (operation.type) {
    case "setText":
      return applyTextLeaf(working, operation.nodeId, operation.path, (leaf) => { leaf.text = operation.text }) ? working : null
    case "setTextMarks":
      return applyTextLeaf(working, operation.nodeId, operation.path, (leaf) => {
        for (const [mark, value] of Object.entries(operation.marks)) {
          if (value === null || value === false || value === "") delete leaf[mark]
          else leaf[mark] = value
        }
      }) ? working : null
    case "setElementProperties":
      return rewriteNode(working.content as unknown[], operation.nodeId, (node) => {
        for (const field of operation.unset) delete node[field]
        Object.assign(node, operation.properties)
        // Shapes are the drawing's source: rebuild their strokes, or drop them when shapes are unset.
        if (node.type === "drawing" && (Object.hasOwn(operation.properties, "shapes") || operation.unset.includes("shapes"))) {
          if (Array.isArray(node.strokes) && !Array.isArray(node.shapes)) node.strokes = node.strokes.filter((stroke) => !isShapeStroke(stroke))
          Object.assign(node, withCompiledShapes(node))
        }
        return true
      }) ? working : null
    case "wrapTextInLink":
      return applyTextLeaf(working, operation.nodeId, operation.path, (_leaf, siblings, index) => {
        siblings.splice(index, 1, ...linkSegments(_leaf, operation.start, operation.end, operation.linkId, operation.url, operation.target))
      }) ? working : null
    case "unwrapLink":
      return unwrapLink(working.content as unknown[], operation.linkId) ? working : null
    case "setTableCellContent": {
      const table = findTable(working, operation.tableId)
      const rows = table ? tableRows(table) : null
      const cell = asRecord((rows?.[operation.rowIndex]?.children as unknown[] | undefined)?.[operation.cellIndex])
      if (!cell) return null
      cell.children = JSON.parse(JSON.stringify(operation.content)) as unknown[]
      return working
    }
    case "insertTableRow": {
      const table = findTable(working, operation.tableId)
      const rows = table?.children
      if (!Array.isArray(rows)) return null
      rows.splice(operation.index, 0, JSON.parse(JSON.stringify(operation.row)) as unknown)
      return working
    }
    case "removeTableRow": {
      const table = findTable(working, operation.tableId)
      if (!Array.isArray(table?.children)) return null
      const index = table.children.findIndex((row) => asRecord(row)?.id === operation.rowId)
      if (index < 0) return null
      table.children.splice(index, 1)
      return working
    }
    case "insertTableColumn": {
      const table = findTable(working, operation.tableId)
      const rows = table ? tableRows(table) : null
      if (!rows) return null
      rows.forEach((row, index) => (row.children as unknown[]).splice(operation.index, 0, JSON.parse(JSON.stringify(operation.cells[index])) as unknown))
      return working
    }
    case "removeTableColumn": {
      const table = findTable(working, operation.tableId)
      const rows = table ? tableRows(table) : null
      if (!rows) return null
      rows.forEach((row) => (row.children as unknown[]).splice(operation.index, 1))
      return working
    }
  }
}

export function validateExtendedResult(content: DocumentContent): string | null {
  const parsed = CONTENT_SCHEMA.safeParse(content)
  return parsed.success ? null : parsed.error.issues[0]?.message ?? "Edited native content is invalid"
}

export const EXTENDED_OPERATION_NAMES = [...EXTENDED_NAMES]
export const EXTENDED_PROPERTY_NAMES = [...new Set(Object.values(NATIVE_ELEMENT_EDITABLE_PROPERTY_SCHEMAS).flatMap((fields) => Object.keys(fields)))]
export const EXTENDED_OPERATION_ARGUMENT_SCHEMAS = OPERATION_ARGUMENT_SCHEMAS
