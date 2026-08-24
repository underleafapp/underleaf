import { describe, it, expect } from "vitest"
import type { Block } from "@/types/block"
import {
  reorderSingleBlock,
  reorderMultiBlocks,
  moveBlockToTop,
  moveBlockToBottom,
  moveBlocksToTop,
  moveBlocksToBottom,
  insertBlockAt,
  removeBlockById,
  removeBlocksById,
  updateBlockData,
  turnBlockInto,
  parseMarkdownToBlocks,
  createBlockWithText,
  setBlockPrimaryText,
  isMergeableBlock,
  isTextLikeBlock,
} from "./block-operations"

function block(id: string, name?: string): Block {
  return { id, type: "section", data: { heading: name ?? id, content: "" }, name } as unknown as Block
}

describe("reorderSingleBlock", () => {
  const blocks = [block("a"), block("b"), block("c"), block("d"), block("e")]

  it("moves a block to an earlier position", () => {
    const result = reorderSingleBlock(blocks, "c", "a")
    expect(result.map((b) => b.id)).toEqual(["c", "a", "b", "d", "e"])
  })

  it("moves a block to a later position", () => {
    const result = reorderSingleBlock(blocks, "a", "c")
    expect(result.map((b) => b.id)).toEqual(["b", "c", "a", "d", "e"])
  })

  it("does nothing when activeId === overId", () => {
    const result = reorderSingleBlock(blocks, "c", "c")
    expect(result.map((b) => b.id)).toEqual(["a", "b", "c", "d", "e"])
  })

  it("moves first block to last position", () => {
    const result = reorderSingleBlock(blocks, "a", "e")
    expect(result.map((b) => b.id)).toEqual(["b", "c", "d", "e", "a"])
  })

  it("moves last block to first position", () => {
    const result = reorderSingleBlock(blocks, "e", "a")
    expect(result.map((b) => b.id)).toEqual(["e", "a", "b", "c", "d"])
  })

  it("returns original if activeId is not found", () => {
    const result = reorderSingleBlock(blocks, "z", "a")
    expect(result).toBe(blocks)
  })

  it("returns original if overId is not found", () => {
    const result = reorderSingleBlock(blocks, "a", "z")
    expect(result).toBe(blocks)
  })
})

describe("reorderMultiBlocks", () => {
  const blocks = [block("a"), block("b"), block("c"), block("d"), block("e")]

  it("moves adjacent selected blocks to a new position", () => {
    const result = reorderMultiBlocks(blocks, new Set(["a", "b"]), "d")
    expect(result.map((b) => b.id)).toEqual(["c", "a", "b", "d", "e"])
  })

  it("moves non-adjacent selected blocks as a group preserving relative order", () => {
    const result = reorderMultiBlocks(blocks, new Set(["a", "c"]), "d")
    expect(result.map((b) => b.id)).toEqual(["b", "a", "c", "d", "e"])
  })

  it("moves blocks to the start of the list", () => {
    const result = reorderMultiBlocks(blocks, new Set(["c", "d"]), "a")
    expect(result.map((b) => b.id)).toEqual(["c", "d", "a", "b", "e"])
  })

  it("drops blocks before the target, so end-of-list drop goes before last", () => {
    const result = reorderMultiBlocks(blocks, new Set(["a", "b"]), "e")
    expect(result.map((b) => b.id)).toEqual(["c", "d", "a", "b", "e"])
  })

  it("returns original when idsToMove is empty", () => {
    const result = reorderMultiBlocks(blocks, new Set(), "d")
    expect(result).toBe(blocks)
  })

  it("appends to end when overId is not found in remaining", () => {
    const result = reorderMultiBlocks(blocks, new Set(["a", "b"]), "z")
    expect(result.map((b) => b.id)).toEqual(["c", "d", "e", "a", "b"])
  })

  it("ignores idsToMove entries not in the array", () => {
    const result = reorderMultiBlocks(blocks, new Set(["a", "z"]), "c")
    expect(result.map((b) => b.id)).toEqual(["b", "a", "c", "d", "e"])
  })

  it("preserves original order for remaining blocks", () => {
    const result = reorderMultiBlocks(blocks, new Set(["b"]), "d")
    expect(result.map((b) => b.id)).toEqual(["a", "c", "b", "d", "e"])
  })

  it("handles moving all blocks", () => {
    const result = reorderMultiBlocks(blocks, new Set(["a", "b", "c", "d", "e"]), "c")
    expect(result).toEqual(blocks)
  })
})

describe("moveBlockToTop", () => {
  const blocks = [block("a"), block("b"), block("c"), block("d")]

  it("moves a middle block to the top", () => {
    const result = moveBlockToTop(blocks, "c")
    expect(result.map((b) => b.id)).toEqual(["c", "a", "b", "d"])
  })

  it("does nothing if block is already at top", () => {
    const result = moveBlockToTop(blocks, "a")
    expect(result).toBe(blocks)
  })

  it("does nothing if id is not found", () => {
    const result = moveBlockToTop(blocks, "z")
    expect(result).toBe(blocks)
  })

  it("moves second block to top", () => {
    const result = moveBlockToTop(blocks, "b")
    expect(result.map((b) => b.id)).toEqual(["b", "a", "c", "d"])
  })
})

describe("moveBlockToBottom", () => {
  const blocks = [block("a"), block("b"), block("c"), block("d")]

  it("moves a middle block to the bottom", () => {
    const result = moveBlockToBottom(blocks, "b")
    expect(result.map((b) => b.id)).toEqual(["a", "c", "d", "b"])
  })

  it("does nothing if block is already at bottom", () => {
    const result = moveBlockToBottom(blocks, "d")
    expect(result).toBe(blocks)
  })

  it("does nothing if id is not found", () => {
    const result = moveBlockToBottom(blocks, "z")
    expect(result).toBe(blocks)
  })

  it("moves second-to-last block to bottom", () => {
    const result = moveBlockToBottom(blocks, "c")
    expect(result.map((b) => b.id)).toEqual(["a", "b", "d", "c"])
  })
})

describe("moveBlocksToTop", () => {
  const blocks = [block("a"), block("b"), block("c"), block("d")]

  it("moves adjacent selected blocks to the top preserving order", () => {
    const result = moveBlocksToTop(blocks, new Set(["b", "c"]))
    expect(result.map((b) => b.id)).toEqual(["b", "c", "a", "d"])
  })

  it("moves non-adjacent selected blocks to the top preserving order", () => {
    const result = moveBlocksToTop(blocks, new Set(["b", "d"]))
    expect(result.map((b) => b.id)).toEqual(["b", "d", "a", "c"])
  })

  it("does nothing when selection is empty", () => {
    const result = moveBlocksToTop(blocks, new Set())
    expect(result).toBe(blocks)
  })

  it("does nothing when all blocks are selected", () => {
    const result = moveBlocksToTop(blocks, new Set(["a", "b", "c", "d"]))
    expect(result).toBe(blocks)
  })

  it("ignores ids not present in the array", () => {
    const result = moveBlocksToTop(blocks, new Set(["b", "z"]))
    expect(result.map((b) => b.id)).toEqual(["b", "a", "c", "d"])
  })

  it("does nothing when selected blocks are already at the top", () => {
    const result = moveBlocksToTop(blocks, new Set(["a", "b"]))
    expect(result.map((b) => b.id)).toEqual(["a", "b", "c", "d"])
  })
})

describe("moveBlocksToBottom", () => {
  const blocks = [block("a"), block("b"), block("c"), block("d")]

  it("moves adjacent selected blocks to the bottom preserving order", () => {
    const result = moveBlocksToBottom(blocks, new Set(["b", "c"]))
    expect(result.map((b) => b.id)).toEqual(["a", "d", "b", "c"])
  })

  it("moves non-adjacent selected blocks to the bottom preserving order", () => {
    const result = moveBlocksToBottom(blocks, new Set(["a", "c"]))
    expect(result.map((b) => b.id)).toEqual(["b", "d", "a", "c"])
  })

  it("does nothing when selection is empty", () => {
    const result = moveBlocksToBottom(blocks, new Set())
    expect(result).toBe(blocks)
  })

  it("does nothing when all blocks are selected", () => {
    const result = moveBlocksToBottom(blocks, new Set(["a", "b", "c", "d"]))
    expect(result).toBe(blocks)
  })

  it("ignores ids not present in the array", () => {
    const result = moveBlocksToBottom(blocks, new Set(["b", "z"]))
    expect(result.map((b) => b.id)).toEqual(["a", "c", "d", "b"])
  })

  it("does nothing when selected blocks are already at the bottom", () => {
    const result = moveBlocksToBottom(blocks, new Set(["c", "d"]))
    expect(result.map((b) => b.id)).toEqual(["a", "b", "c", "d"])
  })
})

describe("insertBlockAt", () => {
  const newBlock = block("new")
  const blocks = [block("a"), block("b"), block("c")]

  it("inserts after a middle block (offset = 1)", () => {
    const result = insertBlockAt(blocks, "a", newBlock, 1)
    expect(result.map((b) => b.id)).toEqual(["a", "new", "b", "c"])
  })

  it("inserts before a middle block (offset = 0)", () => {
    const result = insertBlockAt(blocks, "b", newBlock, 0)
    expect(result.map((b) => b.id)).toEqual(["a", "new", "b", "c"])
  })

  it("appends when targetId is not found", () => {
    const result = insertBlockAt(blocks, "z", newBlock, 0)
    expect(result.map((b) => b.id)).toEqual(["a", "b", "c", "new"])
  })

  it("inserts at the end when offset points beyond array", () => {
    const result = insertBlockAt(blocks, "c", newBlock, 1)
    expect(result.map((b) => b.id)).toEqual(["a", "b", "c", "new"])
  })

  it("inserts at beginning when target is first and offset is 0", () => {
    const result = insertBlockAt(blocks, "a", newBlock, 0)
    expect(result.map((b) => b.id)).toEqual(["new", "a", "b", "c"])
  })
})

describe("removeBlockById", () => {
  const blocks = [block("a"), block("b"), block("c"), block("d")]

  it("removes a middle block", () => {
    const result = removeBlockById(blocks, "b")
    expect(result.map((b) => b.id)).toEqual(["a", "c", "d"])
  })

  it("removes the first block", () => {
    const result = removeBlockById(blocks, "a")
    expect(result.map((b) => b.id)).toEqual(["b", "c", "d"])
  })

  it("removes the last block", () => {
    const result = removeBlockById(blocks, "d")
    expect(result.map((b) => b.id)).toEqual(["a", "b", "c"])
  })

  it("returns original array if id is not found", () => {
    const result = removeBlockById(blocks, "z")
    expect(result).toEqual(blocks)
    expect(result).not.toBe(blocks)
  })

  it("removes multiple blocks when called repeatedly", () => {
    const r1 = removeBlockById(blocks, "a")
    const r2 = removeBlockById(r1, "c")
    expect(r2.map((b) => b.id)).toEqual(["b", "d"])
  })
})

describe("removeBlocksById", () => {
  const blocks = [block("a"), block("b"), block("c"), block("d")]

  it("removes multiple blocks at once", () => {
    const result = removeBlocksById(blocks, new Set(["a", "c"]))
    expect(result.map((b) => b.id)).toEqual(["b", "d"])
  })

  it("removes a single block", () => {
    const result = removeBlocksById(blocks, new Set(["b"]))
    expect(result.map((b) => b.id)).toEqual(["a", "c", "d"])
  })

  it("returns a new array when ids do not match anything", () => {
    const result = removeBlocksById(blocks, new Set(["z"]))
    expect(result.map((b) => b.id)).toEqual(["a", "b", "c", "d"])
    expect(result).not.toBe(blocks)
  })

  it("returns empty array when everything is removed", () => {
    const result = removeBlocksById(blocks, new Set(["a", "b", "c", "d"]))
    expect(result).toEqual([])
  })

  it("returns original array when selection is empty", () => {
    const result = removeBlocksById(blocks, new Set())
    expect(result.map((b) => b.id)).toEqual(["a", "b", "c", "d"])
  })
})

describe("updateBlockData", () => {
  const blocks = [block("a"), block("b")]

  it("updates data on the matching block", () => {
    const result = updateBlockData(blocks, "a", { heading: "Updated" })
    expect(result[0].id).toBe("a")
    expect((result[0].data as Record<string, unknown>).heading).toBe("Updated")
    expect(result[1]).toBe(blocks[1])
  })

  it("returns original blocks if id is not found", () => {
    const result = updateBlockData(blocks, "z", { heading: "X" })
    expect(result.map((b) => b.id)).toEqual(["a", "b"])
  })

  it("merges partial data without removing existing fields", () => {
    const blocksWithExtra = [
      { ...block("a"), data: { heading: "Original", content: "keep", extra: "stay" } as Record<string, unknown> },
      block("b"),
    ] as Block[]
    const result = updateBlockData(blocksWithExtra, "a", { heading: "Modified" })
    const data = result[0].data as Record<string, unknown>
    expect(data.heading).toBe("Modified")
    expect(data.content).toBe("keep")
    expect(data.extra).toBe("stay")
  })
})

describe("turnBlockInto", () => {
  it("turns a heading into a paragraph retaining text", () => {
    const headingBlock: Block = {
      id: "h1",
      type: "heading",
      name: "Heading",
      data: { text: "My Title", level: 1 },
    }
    const result = turnBlockInto(headingBlock, "paragraph")
    expect(result.type).toBe("paragraph")
    expect((result.data as any).content).toBe("My Title")
  })

  it("turns a paragraph into a list", () => {
    const paraBlock: Block = {
      id: "p1",
      type: "paragraph",
      name: "Paragraph",
      data: { content: "Item 1\nItem 2" },
    }
    const result = turnBlockInto(paraBlock, "list")
    expect(result.type).toBe("list")
    expect((result.data as any).items).toEqual(["Item 1", "Item 2"])
  })

  it("turns a block into code", () => {
    const paraBlock: Block = {
      id: "p1",
      type: "paragraph",
      name: "Paragraph",
      data: { content: "print('hello')" },
    }
    const result = turnBlockInto(paraBlock, "code")
    expect(result.type).toBe("code")
    expect((result.data as any).code).toBe("print('hello')")
  })

  it("does nothing if already the target type", () => {
    const paraBlock: Block = {
      id: "p1",
      type: "paragraph",
      name: "Paragraph",
      data: { content: "same" },
    }
    const result = turnBlockInto(paraBlock, "paragraph")
    expect(result).toBe(paraBlock)
  })
})

describe("parseMarkdownToBlocks", () => {
  it("parses multi-type markdown into native blocks", () => {
    const md = `# Title

A paragraph with text.

\`\`\`typescript
const x = 1
\`\`\`

- Bullet item 1
- Bullet item 2

> A nice quote

$$
E = mc^2
$$`

    const result = parseMarkdownToBlocks(md)
    expect(result.length).toBe(6)
    expect(result[0].type).toBe("heading")
    expect((result[0].data as any).text).toBe("Title")
    expect(result[1].type).toBe("paragraph")
    expect((result[1].data as any).content).toBe("A paragraph with text.")
    expect(result[2].type).toBe("code")
    expect((result[2].data as any).code).toBe("const x = 1")
    expect((result[2].data as any).language).toBe("typescript")
    expect(result[3].type).toBe("list")
    expect((result[3].data as any).items).toEqual(["Bullet item 1", "Bullet item 2"])
    expect(result[4].type).toBe("blockquote")
    expect((result[4].data as any).quote).toBe("A nice quote")
    expect(result[5].type).toBe("math")
    expect((result[5].data as any).equation).toBe("E = mc^2")
  })

  it("returns empty array for empty string", () => {
    expect(parseMarkdownToBlocks("")).toEqual([])
    expect(parseMarkdownToBlocks("   \n\n  ")).toEqual([])
  })
})

describe("setBlockPrimaryText & createBlockWithText", () => {
  it("creates block with appropriate primary text", () => {
    const heading = createBlockWithText("heading", "My Title")
    expect(heading.type).toBe("heading")
    expect((heading.data as any).text).toBe("My Title")

    const quote = createBlockWithText("blockquote", "Deep thought")
    expect(quote.type).toBe("blockquote")
    expect((quote.data as any).quote).toBe("Deep thought")

    const code = createBlockWithText("code", "console.log('hi')")
    expect(code.type).toBe("code")
    expect((code.data as any).code).toBe("console.log('hi')")
  })

  it("updates primary text preserving other properties", () => {
    const heading: Block = {
      id: "h1",
      type: "heading",
      name: "Heading",
      data: { text: "Old Title", level: 2, variant: "decorative", accentColor: "#ff0000" },
    }
    const updated = setBlockPrimaryText(heading, "New Title")
    expect((updated.data as any).text).toBe("New Title")
    expect((updated.data as any).level).toBe(2)
    expect((updated.data as any).variant).toBe("decorative")
    expect((updated.data as any).accentColor).toBe("#ff0000")
  })

  it("checks mergeability and text-likeness correctly", () => {
    expect(isMergeableBlock("paragraph")).toBe(true)
    expect(isMergeableBlock("heading")).toBe(true)
    expect(isMergeableBlock("code")).toBe(false)
    expect(isMergeableBlock("table")).toBe(false)
    expect(isMergeableBlock("image")).toBe(false)

    expect(isTextLikeBlock("paragraph")).toBe(true)
    expect(isTextLikeBlock("code")).toBe(true)
    expect(isTextLikeBlock("image")).toBe(false)
  })
})

