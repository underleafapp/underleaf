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

import { marked, type Tokens } from "marked"
import { getDefaultBlockName, getDefaultData, type BlockType, type HeadingLevel } from "@/types/block"

export function extractBlockText(block: Block): string {
  const d = block.data as Record<string, unknown>
  if (typeof d.content === "string") return d.content
  if (typeof d.text === "string") return d.text
  if (typeof d.quote === "string") return d.quote
  if (typeof d.code === "string") return d.code
  if (typeof d.heading === "string") return d.heading
  if (typeof d.equation === "string") return d.equation
  if (Array.isArray(d.items) && d.items.length > 0) {
    return d.items.map((it) => (typeof it === "string" ? it : "")).join("\n")
  }
  return ""
}

export function isTextLikeBlock(type: BlockType): boolean {
  return (
    type === "paragraph" ||
    type === "heading" ||
    type === "section" ||
    type === "blockquote" ||
    type === "callout" ||
    type === "code" ||
    type === "math"
  )
}

export function isMergeableBlock(type: BlockType): boolean {
  return (
    type === "paragraph" ||
    type === "heading" ||
    type === "section" ||
    type === "blockquote" ||
    type === "callout"
  )
}

export function setBlockPrimaryText(block: Block, text: string): Block {
  const d = { ...block.data } as Record<string, unknown>
  switch (block.type) {
    case "heading":
      d.text = text
      break
    case "paragraph":
      d.content = text
      break
    case "blockquote":
      d.quote = text
      break
    case "callout":
      d.content = text
      break
    case "code":
      d.code = text
      break
    case "math":
      d.equation = text
      break
    case "section":
      if (typeof d.content === "string" && d.content.length > 0) {
        d.content = text
      } else if (typeof d.heading === "string") {
        d.heading = text
      } else {
        d.content = text
      }
      break
    default:
      if ("content" in d) d.content = text
      else if ("text" in d) d.text = text
      break
  }
  return { ...block, data: d as Block["data"] }
}

export function createBlockWithText(type: BlockType, text: string, defaults?: Record<string, unknown>): Block {
  const baseData = defaults ? { ...getDefaultData(type), ...defaults } : getDefaultData(type)
  const d = { ...baseData } as Record<string, unknown>
  switch (type) {
    case "heading":
      d.text = text
      break
    case "paragraph":
      d.content = text
      break
    case "blockquote":
      d.quote = text
      break
    case "callout":
      d.content = text
      break
    case "code":
      d.code = text
      break
    case "math":
      d.equation = text
      break
    case "section":
      d.content = text
      break
    default:
      if ("content" in d) d.content = text
      else if ("text" in d) d.text = text
      break
  }
  return {
    id: crypto.randomUUID(),
    type,
    data: d as Block["data"],
    name: getDefaultBlockName(type),
  }
}

export function turnBlockInto(block: Block, targetType: BlockType): Block {
  if (block.type === targetType) return block
  const rawText = extractBlockText(block)
  const baseData = getDefaultData(targetType)

  let data: Record<string, unknown> = { ...baseData }
  switch (targetType) {
    case "heading":
      data = { ...baseData, text: rawText.split("\n")[0] || "", level: 1, variant: "plain" }
      break
    case "paragraph":
      data = { ...baseData, content: rawText }
      break
    case "list":
      data = {
        ...baseData,
        ordered: false,
        items: rawText ? rawText.split("\n").filter((l) => l.trim().length > 0) : [""],
      }
      if (!Array.isArray(data.items) || data.items.length === 0) data.items = [""]
      break
    case "blockquote":
      data = { ...baseData, quote: rawText }
      break
    case "callout":
      data = { ...baseData, content: rawText, variant: "info" }
      break
    case "code":
      data = { ...baseData, code: rawText, language: "python" }
      break
    case "math":
      data = { ...baseData, equation: rawText, isBlock: true }
      break
    case "section":
      data = { ...baseData, heading: rawText.split("\n")[0] || "", content: rawText.split("\n").slice(1).join("\n") }
      break
    default:
      data = { ...baseData }
  }

  return {
    ...block,
    type: targetType,
    name: getDefaultBlockName(targetType),
    data: data as Block["data"],
  }
}

export function parseMarkdownToBlocks(markdown: string): Block[] {
  if (!markdown || !markdown.trim()) return []
  const tokens = marked.lexer(markdown)
  const blocks: Block[] = []

  for (const token of tokens) {
    if (token.type === "space") continue

    if (token.type === "heading") {
      const h = token as Tokens.Heading
      const level = Math.min(6, Math.max(1, h.depth)) as HeadingLevel
      blocks.push({
        id: crypto.randomUUID(),
        type: "heading",
        name: getDefaultBlockName("heading"),
        data: {
          text: h.text,
          level,
          variant: "plain",
        },
      })
    } else if (token.type === "code") {
      const c = token as Tokens.Code
      blocks.push({
        id: crypto.randomUUID(),
        type: "code",
        name: getDefaultBlockName("code"),
        data: {
          code: c.text,
          language: c.lang || "python",
        },
      })
    } else if (token.type === "list") {
      const l = token as Tokens.List
      const items = l.items.map((item) => item.text)
      blocks.push({
        id: crypto.randomUUID(),
        type: "list",
        name: getDefaultBlockName("list"),
        data: {
          ordered: l.ordered,
          items: items.length > 0 ? items : [""],
          start: l.start || 1,
        },
      })
    } else if (token.type === "blockquote") {
      const b = token as Tokens.Blockquote
      blocks.push({
        id: crypto.randomUUID(),
        type: "blockquote",
        name: getDefaultBlockName("blockquote"),
        data: {
          quote: b.text,
        },
      })
    } else if (token.type === "table") {
      const t = token as Tokens.Table
      const headers = t.header.map((c) => c.text)
      const rows = t.rows.map((r) => r.map((c) => c.text))
      blocks.push({
        id: crypto.randomUUID(),
        type: "table",
        name: getDefaultBlockName("table"),
        data: {
          caption: "",
          headers,
          rows,
          showHeader: true,
        },
      })
    } else if (token.type === "hr") {
      blocks.push({
        id: crypto.randomUUID(),
        type: "hr",
        name: getDefaultBlockName("hr"),
        data: {},
      })
    } else if (token.type === "paragraph") {
      const p = token as Tokens.Paragraph
      const trimmed = p.text.trim()
      if (trimmed.startsWith("$$") && trimmed.endsWith("$$") && trimmed.length >= 4) {
        const equation = trimmed.slice(2, -2).trim()
        blocks.push({
          id: crypto.randomUUID(),
          type: "math",
          name: getDefaultBlockName("math"),
          data: {
            equation,
            isBlock: true,
            caption: "",
          },
        })
      } else {
        blocks.push({
          id: crypto.randomUUID(),
          type: "paragraph",
          name: getDefaultBlockName("paragraph"),
          data: {
            content: p.text,
          },
        })
      }
    }
  }

  return blocks
}
