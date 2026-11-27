import * as Y from "yjs"
import { slateNodesToInsertDelta, yTextToSlateElement } from "@slate-yjs/core"
import type { Descendant } from "slate"
import { canonicalJson } from "@underleaf/document-core/digest"
import { contentRoot, metadataMap, type DocumentMetadata } from "./document"

type Block = Record<string, unknown> & { id?: string; children?: unknown[] }
type Leaf = Record<string, unknown> & { text: string }

export interface BlockChangeInput {
  /** Content the change was computed from. */
  base: readonly unknown[]
  /** Content the change produced. */
  target: readonly unknown[]
  baseMetadata?: DocumentMetadata
  targetMetadata?: DocumentMetadata
}

export type BlockChangeResult =
  | { ok: true; changedBlockIds: string[] }
  | { ok: false; conflictBlockIds: string[]; metadataConflict: boolean }

const same = (left: unknown, right: unknown) => canonicalJson(left) === canonicalJson(right)

function blockId(value: unknown): string | undefined {
  return value && typeof value === "object" && typeof (value as Block).id === "string" ? (value as Block).id : undefined
}

function byId(blocks: readonly unknown[]): Map<string, Block> {
  const result = new Map<string, Block>()
  for (const block of blocks) {
    const id = blockId(block)
    if (id) result.set(id, block as Block)
  }
  return result
}

interface LiveBlock { id: string | undefined; element: Y.XmlText; value: Block }

function liveBlocks(root: Y.XmlText): LiveBlock[] {
  return root.toDelta().flatMap((entry: { insert: unknown }) => {
    if (!(entry.insert instanceof Y.XmlText)) return []
    const value = yTextToSlateElement(entry.insert) as unknown as Block
    return [{ id: blockId(value), element: entry.insert, value }]
  })
}

/** Ids whose relative order differs between base and target (moved blocks). */
function movedIds(base: readonly string[], target: readonly string[]): Set<string> {
  const common = new Set(base.filter((id) => target.includes(id)))
  const left = base.filter((id) => common.has(id))
  const right = target.filter((id) => common.has(id))
  const lengths = Array.from({ length: left.length + 1 }, () => new Array<number>(right.length + 1).fill(0))
  for (let i = left.length - 1; i >= 0; i--) {
    for (let j = right.length - 1; j >= 0; j--) {
      lengths[i]![j] = left[i] === right[j] ? lengths[i + 1]![j + 1]! + 1 : Math.max(lengths[i + 1]![j]!, lengths[i]![j + 1]!)
    }
  }
  const kept = new Set<string>()
  let i = 0, j = 0
  while (i < left.length && j < right.length) {
    if (left[i] === right[j]) { kept.add(left[i]!); i++; j++ }
    else if (lengths[i + 1]![j]! >= lengths[i]![j + 1]!) i++
    else j++
  }
  return new Set([...common].filter((id) => !kept.has(id)))
}

function isFlatText(block: Block): block is Block & { children: Leaf[] } {
  return Array.isArray(block.children) && block.children.every((child) => child && typeof child === "object" && typeof (child as Leaf).text === "string")
}

function props(block: Block): Record<string, unknown> {
  const { children: _children, ...rest } = block
  return rest
}

function marks(leaf: Leaf): string {
  const { text: _text, ...rest } = leaf
  return canonicalJson(rest)
}

/** Expand leaves into per-character mark keys so prefix/suffix comparison respects formatting. */
function characters(leaves: readonly Leaf[]): { char: string; marks: string; attributes: Record<string, unknown> }[] {
  return leaves.flatMap((leaf) => {
    const { text, ...attributes } = leaf
    const key = marks(leaf)
    return Array.from(text).map((char) => ({ char, marks: key, attributes }))
  })
}

/**
 * Character-level edit of one text block. Only the changed span is deleted and
 * reinserted, so concurrent typing elsewhere in the paragraph survives.
 */
function editText(element: Y.XmlText, base: Block & { children: Leaf[] }, target: Block & { children: Leaf[] }): void {
  const before = characters(base.children)
  const after = characters(target.children)
  let prefix = 0
  while (prefix < before.length && prefix < after.length && before[prefix]!.char === after[prefix]!.char && before[prefix]!.marks === after[prefix]!.marks) prefix++
  let suffix = 0
  while (suffix < before.length - prefix && suffix < after.length - prefix
    && before[before.length - 1 - suffix]!.char === after[after.length - 1 - suffix]!.char
    && before[before.length - 1 - suffix]!.marks === after[after.length - 1 - suffix]!.marks) suffix++
  // Y.XmlText offsets are UTF-16 code units; Array.from splits by code point.
  const offset = before.slice(0, prefix).reduce((sum, item) => sum + item.char.length, 0)
  const removed = before.slice(prefix, before.length - suffix).reduce((sum, item) => sum + item.char.length, 0)
  if (removed > 0) element.delete(offset, removed)
  let position = offset
  const inserted = after.slice(prefix, after.length - suffix)
  for (let index = 0; index < inserted.length;) {
    const key = inserted[index]!.marks
    let text = ""
    while (index < inserted.length && inserted[index]!.marks === key) text += inserted[index++]!.char
    element.insert(position, text, { ...inserted[index - 1]!.attributes })
    position += text.length
  }
}

function setProps(element: Y.XmlText, base: Block, target: Block): void {
  const before = props(base)
  const after = props(target)
  for (const key of Object.keys(before)) if (!(key in after)) element.removeAttribute(key)
  for (const [key, value] of Object.entries(after)) if (!same(before[key], value)) element.setAttribute(key, value as never)
}

function insertBlock(root: Y.XmlText, index: number, block: Block): void {
  root.applyDelta([...(index > 0 ? [{ retain: index }] : []), ...slateNodesToInsertDelta([block as unknown as Descendant])], { sanitize: false })
}

/**
 * Apply the difference between `base` and `target` to the live Y.Doc at block
 * granularity. A block the change touches must still equal its base version
 * live; otherwise nothing is applied and the conflicting ids are returned.
 * Blocks the change does not touch are never modified.
 */
export function applyBlockChange(ydoc: Y.Doc, input: BlockChangeInput, origin: unknown): BlockChangeResult {
  const root = contentRoot(ydoc)
  const base = byId(input.base)
  const target = byId(input.target)
  const baseOrder = input.base.map(blockId).filter((id): id is string => !!id)
  const targetOrder = input.target.map(blockId).filter((id): id is string => !!id)
  const moved = movedIds(baseOrder, targetOrder)
  const removed = baseOrder.filter((id) => !target.has(id) || moved.has(id))
  const updated = targetOrder.filter((id) => base.has(id) && !moved.has(id) && !same(base.get(id), target.get(id)))
  const inserted = targetOrder.filter((id) => !base.has(id) || moved.has(id))

  const live = liveBlocks(root)
  const liveById = new Map(live.flatMap((block) => block.id ? [[block.id, block] as const] : []))
  const conflicts = [...new Set([...removed, ...updated])].filter((id) => {
    const current = liveById.get(id)
    return !current || !same(current.value, base.get(id))
  })
  const metadataKeys = input.baseMetadata && input.targetMetadata
    ? (["title", "publishing", "variables"] as const).filter((key) => !same(input.baseMetadata![key], input.targetMetadata![key]))
    : []
  const meta = metadataMap(ydoc)
  const metadataConflict = metadataKeys.some((key) => !same(meta.get(key), input.baseMetadata![key]))
  if (conflicts.length > 0 || metadataConflict) return { ok: false, conflictBlockIds: conflicts, metadataConflict }

  ydoc.transact(() => {
    for (const id of updated) {
      const element = liveById.get(id)!.element
      const before = base.get(id)!
      const after = target.get(id)!
      if (before.type === after.type && isFlatText(before) && isFlatText(after)) {
        setProps(element, before, after)
        editText(element, before, after)
      } else {
        const index = liveBlocks(root).findIndex((block) => block.id === id)
        root.delete(index, 1)
        insertBlock(root, index, after)
      }
    }
    for (const id of removed) {
      const index = liveBlocks(root).findIndex((block) => block.id === id)
      if (index >= 0) root.delete(index, 1)
    }
    for (const id of inserted) {
      const position = targetOrder.indexOf(id)
      let index = 0
      for (let previous = position - 1; previous >= 0; previous--) {
        const anchor = liveBlocks(root).findIndex((block) => block.id === targetOrder[previous])
        if (anchor >= 0) { index = anchor + 1; break }
      }
      insertBlock(root, index, target.get(id)!)
    }
    for (const key of metadataKeys) meta.set(key, input.targetMetadata![key])
  }, origin)
  return { ok: true, changedBlockIds: [...new Set([...removed, ...updated, ...inserted])] }
}
