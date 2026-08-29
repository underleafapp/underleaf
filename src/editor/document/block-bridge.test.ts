import { describe, it, expect } from "vitest"
import { plateNodesToBlocks, blocksToPlateNodes } from "./block-bridge"
import type { Block } from "@/types/block"

describe("block-bridge", () => {
  it("converts plate nodes to blocks", () => {
    const plateNodes = [
      { id: "h-1", type: "h1", children: [{ text: "Hello World" }] },
      { id: "p-1", type: "p", children: [{ text: "This is a paragraph" }] },
      { id: "b-1", type: "blockquote", children: [{ text: "A wise quote" }] },
      {
        id: "c-1",
        type: "code_block",
        lang: "typescript",
        children: [
          { type: "code_line", children: [{ text: "const x = 1" }] },
          { type: "code_line", children: [{ text: "console.log(x)" }] },
        ],
      },
    ]

    const blocks = plateNodesToBlocks(plateNodes)
    expect(blocks).toHaveLength(4)
    expect(blocks[0].type).toBe("heading")
    expect((blocks[0].data as any).text).toBe("Hello World")
    expect((blocks[0].data as any).level).toBe(1)
    expect(blocks[1].type).toBe("paragraph")
    expect((blocks[1].data as any).content).toBe("This is a paragraph")
    expect(blocks[2].type).toBe("blockquote")
    expect(blocks[3].type).toBe("code")
    expect((blocks[3].data as any).code).toBe("const x = 1\nconsole.log(x)")
    expect((blocks[3].data as any).language).toBe("typescript")
  })

  it("converts blocks back to plate nodes", () => {
    const blocks: Block[] = [
      {
        id: "h-1",
        type: "heading",
        name: "Heading",
        data: { text: "Doc Title", level: 2 },
      } as unknown as Block,
      {
        id: "p-1",
        type: "paragraph",
        name: "Paragraph",
        data: { content: "Sample text" },
      } as unknown as Block,
      {
        id: "c-1",
        type: "code",
        name: "Code",
        data: { code: "let a = 2", language: "javascript" },
      } as unknown as Block,
    ]

    const nodes = blocksToPlateNodes(blocks)
    expect(nodes).toHaveLength(3)
    expect(nodes[0].type).toBe("h2")
    expect((nodes[0].children as any)[0].text).toBe("Doc Title")
    expect(nodes[1].type).toBe("p")
    expect((nodes[1].children as any)[0].text).toBe("Sample text")
    expect(nodes[2].type).toBe("code_block")
    expect(nodes[2].lang).toBe("javascript")
  })

  it("handles empty blocks and returns a default paragraph", () => {
    const nodes = blocksToPlateNodes([])
    expect(nodes).toHaveLength(1)
    expect(nodes[0].type).toBe("p")
  })

  it("converts image, page_break, and toc blocks to plate nodes", () => {
    const blocks: Block[] = [
      {
        id: "img-1",
        type: "image",
        name: "Image",
        data: { imageUrl: "https://example.com/pic.png", caption: "Caption" },
      } as unknown as Block,
      {
        id: "pb-1",
        type: "page_break",
        name: "Page Break",
        data: {},
      } as unknown as Block,
      {
        id: "toc-1",
        type: "toc",
        name: "Table of Contents",
        data: { title: "Contents" },
      } as unknown as Block,
    ]

    const nodes = blocksToPlateNodes(blocks)
    expect(nodes).toHaveLength(3)
    expect(nodes[0].type).toBe("img")
    expect(nodes[0].url).toBe("https://example.com/pic.png")
    expect(nodes[0].caption).toBe("Caption")
    expect(nodes[1].type).toBe("page_break")
    expect(nodes[2].type).toBe("toc")
    expect(nodes[2].title).toBe("Contents")
  })

  it("round-trips marked and plugin-rich nodes without flattening them", () => {
    const original = {
      id: "rich-1",
      type: "p",
      align: "center",
      children: [
        { text: "Bold", bold: true, link: "https://example.com" },
        { text: " and italic", italic: true },
      ],
    }
    const [roundTripped] = blocksToPlateNodes(plateNodesToBlocks([original] as any)) as any
    expect(roundTripped).toEqual(original)
  })
})
