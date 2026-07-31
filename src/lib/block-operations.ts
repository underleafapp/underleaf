import type { Block } from "@/types/block"

export function reorderSingleBlock(blocks: Block[], activeId: string, overId: string): Block[] {
  const oldIdx = blocks.findIndex((b) => b.id === activeId)
  const newIdx = blocks.findIndex((b) => b.id === overId)
  if (oldIdx === -1 || newIdx === -1) return blocks
  const result = [...blocks]
  const [removed] = result.splice(oldIdx, 1)
  result.splice(newIdx, 0, removed)
  return result
}

export function reorderMultiBlocks(blocks: Block[], idsToMove: Set<string>, overId: string): Block[] {
  const selected = blocks.filter((b) => idsToMove.has(b.id))
  if (selected.length === 0) return blocks
  const remaining = blocks.filter((b) => !idsToMove.has(b.id))
  const overIdx = remaining.findIndex((b) => b.id === overId)
  if (overIdx === -1) return [...remaining, ...selected]
  const result = [...remaining]
  result.splice(overIdx, 0, ...selected)
  return result
}

export function moveBlockToTop(blocks: Block[], id: string): Block[] {
  const idx = blocks.findIndex((b) => b.id === id)
  if (idx <= 0) return blocks
  const result = [...blocks]
  const [block] = result.splice(idx, 1)
  result.unshift(block)
  return result
}

export function moveBlockToBottom(blocks: Block[], id: string): Block[] {
  const idx = blocks.findIndex((b) => b.id === id)
  if (idx === -1 || idx === blocks.length - 1) return blocks
  const result = [...blocks]
  const [block] = result.splice(idx, 1)
  result.push(block)
  return result
}

export function insertBlockAt(blocks: Block[], targetId: string, newBlock: Block, offset: number): Block[] {
  const idx = blocks.findIndex((b) => b.id === targetId)
  if (idx === -1) return [...blocks, newBlock]
  const result = [...blocks]
  result.splice(idx + offset, 0, newBlock)
  return result
}

export function removeBlockById(blocks: Block[], id: string): Block[] {
  return blocks.filter((b) => b.id !== id)
}

export function removeBlocksById(blocks: Block[], ids: Set<string>): Block[] {
  return blocks.filter((b) => !ids.has(b.id))
}

export function moveBlocksToTop(blocks: Block[], ids: Set<string>): Block[] {
  const selected = blocks.filter((b) => ids.has(b.id))
  if (selected.length === 0 || selected.length === blocks.length) return blocks
  const remaining = blocks.filter((b) => !ids.has(b.id))
  return [...selected, ...remaining]
}

export function moveBlocksToBottom(blocks: Block[], ids: Set<string>): Block[] {
  const selected = blocks.filter((b) => ids.has(b.id))
  if (selected.length === 0 || selected.length === blocks.length) return blocks
  const remaining = blocks.filter((b) => !ids.has(b.id))
  return [...remaining, ...selected]
}

export function updateBlockData(blocks: Block[], id: string, data: Record<string, unknown>): Block[] {
  return blocks.map((b) => {
    if (b.id === id) return { ...b, data: { ...b.data, ...data } as Block["data"] }
    return b
  })
}
