import type { Block, BlockType } from "@/types/block"

export interface SerializedBlock {
  id: string
  type: BlockType
  name?: string
  disabled?: boolean
  data: Record<string, unknown>
}

export function serializeBlock(b: Block): SerializedBlock {
  if (b.type === "image") {
    const { file, preview, ...rest } = b.data as Record<string, unknown> & { file: File | null; preview: string }
    return { id: b.id, type: b.type, name: b.name, disabled: b.disabled, data: rest }
  }
  return { id: b.id, type: b.type, name: b.name, disabled: b.disabled, data: { ...b.data as Record<string, unknown> } }
}

export function serializeBlocks(blocks: Block[]): SerializedBlock[] {
  return blocks.map(serializeBlock)
}

export function deserializeBlock(r: SerializedBlock): Block {
  if (r.type === "image") {
    const data = { ...r.data, file: null, preview: "" }
    return { id: r.id, type: "image", name: r.name, disabled: r.disabled, data } as unknown as Block
  }
  return { id: r.id, type: r.type, name: r.name, disabled: r.disabled, data: r.data } as unknown as Block
}
