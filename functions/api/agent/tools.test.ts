// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { executeTool, TOOL_DEFINITIONS } from "./tools"
import type { Session } from "./types"

beforeEach(() => {
  vi.restoreAllMocks()
  let counter = 0
  vi.spyOn(crypto, "randomUUID").mockImplementation(() => `test-uuid-${++counter}`)
})

function makeSession(overrides: Partial<Session> = {}): Session {
  return {
    id: "sess_1",
    messages: [],
    blocks: [],
    blocksVersion: 0,
    title: "Test Document",
    pdfOptions: {},
    status: "active",
    updatedAt: Date.now(),
    compilationFixCount: 0,
    ...overrides,
  }
}

function makeBlock(id: string, type: string, data: Record<string, unknown> = {}, extras: Record<string, unknown> = {}) {
  return { id, type, data, ...extras }
}

const EMPTY_INITIAL_BLOCKS = "[]"

// ─── TOOL_DEFINITIONS ────────────────────────────────────────────────────

describe("TOOL_DEFINITIONS", () => {
  it("exports an array of tool definitions", () => {
    expect(Array.isArray(TOOL_DEFINITIONS)).toBe(true)
    expect(TOOL_DEFINITIONS.length).toBeGreaterThan(0)
  })

  it("each tool has name, description, and parameters", () => {
    for (const tool of TOOL_DEFINITIONS) {
      expect(tool).toHaveProperty("name")
      expect(tool).toHaveProperty("description")
      expect(tool).toHaveProperty("parameters")
    }
  })

  it("includes all expected tool names", () => {
    const names = TOOL_DEFINITIONS.map(t => t.name).sort()
    expect(names).toEqual([
      "addBlock", "askUser", "complete", "compileDocument",
      "insertBlock", "patchBlockContent", "readBlock", "readBlocks",
      "removeBlock", "reorderBlocks", "selectTemplate",
      "setBlocks", "setCover", "setPdfOption", "setTitle", "showChanges",
      "updateBlock",
    ].sort())
  })
})

// ─── DEFAULT TOOL (unknown tool) ────────────────────────────────────────

describe("executeTool — unknown tool", () => {
  it("returns error for unknown tool name", () => {
    const result = executeTool("nonexistent", {}, makeSession(), EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toContain("Unknown tool")
  })
})

// ─── setBlocks ───────────────────────────────────────────────────────────

describe("executeTool — setBlocks", () => {
  it("replaces all blocks with new set", () => {
    const session = makeSession()
    const result = executeTool("setBlocks", {
      reasoning: "Setting blocks",
      blocks: [
        { id: "b1", type: "section", data: { heading: "Intro", content: "Text" } },
      ],
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect(session.blocks).toHaveLength(1)
    expect((session.blocks[0] as any).type).toBe("section")
  })

  it("handles null/undefined blocks gracefully", () => {
    const session = makeSession()
    const result = executeTool("setBlocks", { reasoning: "test" }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect(session.blocks).toEqual([])
  })

  it("rejects duplicate block IDs", () => {
    const session = makeSession()
    const result = executeTool("setBlocks", {
      reasoning: "test",
      blocks: [
        { id: "b1", type: "section", data: { heading: "A", content: "" } },
        { id: "b1", type: "section", data: { heading: "B", content: "" } },
      ],
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toContain("Duplicate")
  })

  it("hoists legacy cover blocks into pdfOptions.coverPage (last write wins)", () => {
    const session = makeSession()
    const result = executeTool("setBlocks", {
      reasoning: "test",
      blocks: [
        { id: "b1", type: "section", data: { heading: "A", content: "" } },
        { id: "b2", type: "cover", data: { title: "T", author: "A", subject: "", date: "", college: "", registrationNumber: "", lines: [] } },
      ],
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect((session.blocks as any[]).some((b) => b.type === "cover")).toBe(false)
    expect((session.pdfOptions as any).coverPage.title).toBe("T")
  })

  it("rejects structural errors (double toc singleton)", () => {
    const session = makeSession()
    const result = executeTool("setBlocks", {
      reasoning: "test",
      blocks: [
        { id: "b1", type: "toc", data: { title: "Contents" } },
        { id: "b2", type: "toc", data: { title: "Contents" } },
      ],
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/only one.*toc/i)
  })

  it("rejects pagebreak as first block", () => {
    const session = makeSession()
    const result = executeTool("setBlocks", {
      reasoning: "test",
      blocks: [
        { id: "b1", type: "pagebreak", data: {} },
        { id: "b2", type: "section", data: { heading: "A", content: "" } },
        { id: "b3", type: "section", data: { heading: "B", content: "" } },
      ],
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/should not start.*page break/i)
  })

  it("rejects pagebreak as last block", () => {
    const session = makeSession()
    const result = executeTool("setBlocks", {
      reasoning: "test",
      blocks: [
        { id: "b1", type: "section", data: { heading: "A", content: "" } },
        { id: "b2", type: "section", data: { heading: "B", content: "" } },
        { id: "b3", type: "pagebreak", data: {} },
      ],
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/should not end.*page break/i)
  })

  it("assigns random IDs to blocks without IDs", () => {
    const session = makeSession()
    const result = executeTool("setBlocks", {
      reasoning: "test",
      blocks: [
        { type: "section", data: { heading: "A", content: "" } },
        { type: "section", data: { heading: "B", content: "" } },
      ],
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect(session.blocks).toHaveLength(2)
    expect((session.blocks[0] as any).id).toBeTruthy()
    expect((session.blocks[1] as any).id).toBeTruthy()
    expect((session.blocks[0] as any).id).not.toBe((session.blocks[1] as any).id)
  })

  it("preserves existing images by ID match", () => {
    const session = makeSession({
      blocks: [
        makeBlock("img1", "image", { caption: "Old", preview: "data:base64", width: "100%", alignment: "center", borderRadius: 0 }),
      ],
    })
    const result = executeTool("setBlocks", {
      reasoning: "test",
      blocks: [
        { id: "s1", type: "section", data: { heading: "H", content: "C" } },
        { id: "img1", type: "image", data: { caption: "Updated" } },
      ],
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    const img = session.blocks.find((b: any) => b.type === "image") as any
    expect(img).toBeDefined()
    expect(img.id).toBe("img1")
    expect(img.data.caption).toBe("Updated")
    expect(img.data.preview).toBe("data:base64")
  })

  it("does not drop unassigned images when user explicitly asks to remove", () => {
    const session = makeSession({
      messages: [{ role: "user", content: "remove the images from the document" }],
      blocks: [
        makeBlock("img1", "image", { caption: "Old", preview: "data:base64", width: "100%", alignment: "center", borderRadius: 0 }),
      ],
    })
    const result = executeTool("setBlocks", {
      reasoning: "test",
      blocks: [
        { id: "s1", type: "section", data: { heading: "H", content: "C" } },
      ],
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    const imgs = session.blocks.filter((b: any) => b.type === "image")
    expect(imgs).toHaveLength(0)
  })

  it("protects existing code blocks from overwrite", () => {
    const session = makeSession({
      blocks: [
        makeBlock("c1", "code", { language: "python", code: "print('hello world')\nprint('more code')" }),
      ],
    })
    const result = executeTool("setBlocks", {
      reasoning: "test",
      blocks: [
        { id: "c1", type: "code", data: { language: "js", code: "new code" } },
      ],
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/overwrite.*code/i)
  })

  it("rejects table with inconsistent column counts", () => {
    const session = makeSession()
    const result = executeTool("setBlocks", {
      reasoning: "test",
      blocks: [
        { id: "t1", type: "table", data: { caption: "T", headers: ["A", "B"], rows: [["1"]] } },
      ],
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/columns/i)
  })

  it("rejects barchart with mismatched data", () => {
    const session = makeSession()
    const result = executeTool("setBlocks", {
      reasoning: "test",
      blocks: [{
        id: "c1", type: "barchart",
        data: { title: "T", labels: ["A", "B"], datasets: [{ label: "S", data: [1] }], caption: "" },
      }],
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/data points/i)
  })

  it("rejects barchart whose datasets lack a label", () => {
    const session = makeSession()
    const result = executeTool("setBlocks", {
      reasoning: "test",
      blocks: [{
        id: "c1", type: "barchart",
        data: { title: "T", labels: ["A"], datasets: [{ data: [1] }], caption: "" },
      }],
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/label/i)
  })

  it("rejects image with invalid borderRadius", () => {
    const session = makeSession()
    const result = executeTool("setBlocks", {
      reasoning: "test",
      blocks: [{
        id: "i1", type: "image",
        data: { caption: "C", width: "100%", alignment: "center", borderRadius: 100 },
      }],
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/borderRadius/i)
  })

  it("normalizes section level to valid range", () => {
    const session = makeSession()
    const result = executeTool("setBlocks", {
      reasoning: "test",
      blocks: [{ id: "s1", type: "section", data: { heading: "H", content: "C", level: 7 } }],
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect((session.blocks[0] as any).data.level).toBe(1)
  })

  it("rejects math equation with LaTeX syntax", () => {
    const session = makeSession()
    const result = executeTool("setBlocks", {
      reasoning: "test",
      blocks: [{
        id: "m1", type: "math",
        data: { equation: "\\\\frac{a}{b}", isBlock: true, caption: "" },
      }],
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/LaTeX/i)
  })

  it("rejects a cover page with too many lines via setCover", () => {
    const session = makeSession()
    const lines = Array.from({ length: 25 }, (_, i) => ({ label: `L${i}`, value: `V${i}` }))
    const result = executeTool("setCover", {
      enabled: true,
      title: "T",
      lines,
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/20/)
  })

  it("rejects math equation that is too long", () => {
    const session = makeSession()
    const longEq = "x".repeat(6000)
    const result = executeTool("setBlocks", {
      reasoning: "test",
      blocks: [{
        id: "m1", type: "math",
        data: { equation: longEq, isBlock: true, caption: "" },
      }],
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/5,000/)
  })
})

// ─── addBlock ────────────────────────────────────────────────────────────

describe("executeTool — addBlock", () => {
  it("appends a new block to empty session", () => {
    const session = makeSession()
    const result = executeTool("addBlock", {
      reasoning: "Adding section",
      type: "section",
      data: { heading: "Intro", content: "Hello" },
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect(session.blocks).toHaveLength(1)
    expect((session.blocks[0] as any).type).toBe("section")
    expect((session.blocks[0] as any).id).toBeTruthy()
  })

  it("appends to existing blocks", () => {
    const session = makeSession({
      blocks: [makeBlock("b1", "section", { heading: "A", content: "" })],
    })
    const result = executeTool("addBlock", {
      reasoning: "Adding another",
      type: "code",
      data: { language: "python", code: "print('hi')" },
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect(session.blocks).toHaveLength(2)
  })

  it("supports name and disabled", () => {
    const session = makeSession()
    const result = executeTool("addBlock", {
      reasoning: "Adding disabled block",
      type: "section",
      name: "My Section",
      disabled: true,
      data: { heading: "H", content: "C" },
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    const block = session.blocks[0] as any
    expect(block.name).toBe("My Section")
    expect(block.disabled).toBe(true)
  })

  it("normalizes invalid section level to 1", () => {
    const session = makeSession()
    const result = executeTool("addBlock", {
      reasoning: "test",
      type: "section",
      data: { heading: "H", content: "C", level: 0 },
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect((session.blocks[0] as any).data.level).toBe(1)
  })

  it("rejects math with LaTeX", () => {
    const session = makeSession()
    const result = executeTool("addBlock", {
      reasoning: "test",
      type: "math",
      data: { equation: "\\\\alpha + \\\\beta", isBlock: true, caption: "" },
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/LaTeX/i)
  })
})

// ─── insertBlock ────────────────────────────────────────────────────────

describe("executeTool — insertBlock", () => {
  it("inserts before target block", () => {
    const session = makeSession({
      blocks: [
        makeBlock("b1", "section", { heading: "A", content: "" }),
        makeBlock("b2", "section", { heading: "B", content: "" }),
      ],
    })
    const result = executeTool("insertBlock", {
      reasoning: "Insert before B",
      type: "section",
      targetBlockId: "b2",
      position: "before",
      data: { heading: "Before", content: "" },
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect(session.blocks).toHaveLength(3)
    expect((session.blocks[1] as any).data.heading).toBe("Before")
  })

  it("inserts after target block", () => {
    const session = makeSession({
      blocks: [
        makeBlock("b1", "section", { heading: "A", content: "" }),
        makeBlock("b2", "section", { heading: "B", content: "" }),
      ],
    })
    const result = executeTool("insertBlock", {
      reasoning: "Insert after A",
      type: "section",
      targetBlockId: "b1",
      position: "after",
      data: { heading: "After", content: "" },
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect((session.blocks[1] as any).data.heading).toBe("After")
  })

  it("defaults to 'after' when position is not 'before'", () => {
    const session = makeSession({
      blocks: [
        makeBlock("b1", "section", { heading: "A", content: "" }),
      ],
    })
    const result = executeTool("insertBlock", {
      reasoning: "Insert",
      type: "section",
      targetBlockId: "b1",
      position: "invalid",
      data: { heading: "New", content: "" },
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect((session.blocks[1] as any).data.heading).toBe("New")
  })

  it("appends when target is not found", () => {
    const session = makeSession({
      blocks: [makeBlock("b1", "section", { heading: "A", content: "" })],
    })
    const result = executeTool("insertBlock", {
      reasoning: "test",
      type: "section",
      targetBlockId: "nonexistent",
      data: { heading: "New", content: "" },
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/not found/i)
  })

  it("works without targetBlockId (appends)", () => {
    const session = makeSession({
      blocks: [makeBlock("b1", "section", { heading: "A", content: "" })],
    })
    const result = executeTool("insertBlock", {
      reasoning: "test",
      type: "section",
      data: { heading: "New", content: "" },
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect(session.blocks).toHaveLength(2)
    expect((session.blocks[1] as any).data.heading).toBe("New")
  })

  it("supports name and disabled", () => {
    const session = makeSession({
      blocks: [makeBlock("b1", "section", { heading: "A", content: "" })],
    })
    const result = executeTool("insertBlock", {
      reasoning: "test",
      type: "section",
      targetBlockId: "b1",
      name: "Inserted",
      disabled: true,
      data: { heading: "New", content: "" },
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    const block = session.blocks[1] as any
    expect(block.name).toBe("Inserted")
    expect(block.disabled).toBe(true)
  })
})

// ─── updateBlock ─────────────────────────────────────────────────────────

describe("executeTool — updateBlock", () => {
  it("updates block data by ID", () => {
    const session = makeSession({
      blocks: [makeBlock("b1", "section", { heading: "Old", content: "Old" })],
    })
    const result = executeTool("updateBlock", {
      reasoning: "Updating",
      blockId: "b1",
      data: { heading: "New" },
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect((session.blocks[0] as any).data.heading).toBe("New")
    expect((session.blocks[0] as any).data.content).toBe("Old")
  })

  it("rejects non-existent blockId", () => {
    const session = makeSession({
      blocks: [makeBlock("b1", "section", { heading: "A", content: "" })],
    })
    const result = executeTool("updateBlock", {
      reasoning: "test",
      blockId: "nonexistent",
      data: { heading: "New" },
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/not found/i)
  })

  it("rejects empty/invalid blockId", () => {
    const session = makeSession()
    const result = executeTool("updateBlock", {
      reasoning: "test",
      blockId: "",
      data: { heading: "New" },
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/requires valid blockId/i)
  })

  it("handles blockId with trailing commas", () => {
    const session = makeSession({
      blocks: [makeBlock("b1", "section", { heading: "Old", content: "" })],
    })
    const result = executeTool("updateBlock", {
      reasoning: "test",
      blockId: "b1,",
      data: { heading: "New" },
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect((session.blocks[0] as any).data.heading).toBe("New")
  })

  it("updates name and disabled when provided", () => {
    const session = makeSession({
      blocks: [makeBlock("b1", "section", { heading: "A", content: "" })],
    })
    const result = executeTool("updateBlock", {
      reasoning: "test",
      blockId: "b1",
      name: "Renamed",
      disabled: true,
      data: { heading: "B" },
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    const block = session.blocks[0] as any
    expect(block.name).toBe("Renamed")
    expect(block.disabled).toBe(true)
  })

  it("sanitizes unknown data fields", () => {
    const session = makeSession({
      blocks: [makeBlock("b1", "section", { heading: "A", content: "" })],
    })
    const result = executeTool("updateBlock", {
      reasoning: "test",
      blockId: "b1",
      data: { heading: "B", unknownField: "should be removed" },
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect((session.blocks[0] as any).data.unknownField).toBeUndefined()
  })

  it("normalizes field aliases", () => {
    const session = makeSession({
      blocks: [makeBlock("b1", "section", { heading: "Old", content: "" })],
    })
    const result = executeTool("updateBlock", {
      reasoning: "test",
      blockId: "b1",
      data: { title: "New Title" },
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect((session.blocks[0] as any).data.heading).toBe("New Title")
    expect((session.blocks[0] as any).data.title).toBeUndefined()
  })

  it("rejects LaTeX in math blocks", () => {
    const session = makeSession({
      blocks: [makeBlock("m1", "math", { equation: "x^2", isBlock: true, caption: "" })],
    })
    const result = executeTool("updateBlock", {
      reasoning: "test",
      blockId: "m1",
      data: { equation: "\\\\frac{a}{b}" },
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/LaTeX/i)
  })
})

// ─── patchBlockContent ───────────────────────────────────────────────────

describe("executeTool — patchBlockContent", () => {
  it("replaces text in auto-detected field", () => {
    const session = makeSession({
      blocks: [makeBlock("b1", "section", { heading: "H", content: "Hello world" })],
    })
    const result = executeTool("patchBlockContent", {
      reasoning: "Fixing",
      blockId: "b1",
      targetText: "world",
      replacementText: "there",
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect((session.blocks[0] as any).data.content).toBe("Hello there")
  })

  it("replaces text in explicit field", () => {
    const session = makeSession({
      blocks: [makeBlock("b1", "section", { heading: "Hello world", content: "Text" })],
    })
    const result = executeTool("patchBlockContent", {
      reasoning: "test",
      blockId: "b1",
      targetText: "world",
      replacementText: "there",
      field: "heading",
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect((session.blocks[0] as any).data.heading).toBe("Hello there")
  })

  it("returns error when target text not found", () => {
    const session = makeSession({
      blocks: [makeBlock("b1", "section", { heading: "H", content: "Hello" })],
    })
    const result = executeTool("patchBlockContent", {
      reasoning: "test",
      blockId: "b1",
      targetText: "nonexistent",
      replacementText: "x",
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/not found/i)
  })

  it("returns error when block not found", () => {
    const session = makeSession()
    const result = executeTool("patchBlockContent", {
      reasoning: "test",
      blockId: "nonexistent",
      targetText: "x",
      replacementText: "y",
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/not found/i)
  })

  it("handles trailing commas in blockId", () => {
    const session = makeSession({
      blocks: [makeBlock("b1", "section", { heading: "H", content: "Hello world" })],
    })
    const result = executeTool("patchBlockContent", {
      reasoning: "test",
      blockId: "b1,",
      targetText: "world",
      replacementText: "there",
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect((session.blocks[0] as any).data.content).toBe("Hello there")
  })
})

// ─── removeBlock ─────────────────────────────────────────────────────────

describe("executeTool — removeBlock", () => {
  it("removes an existing block by ID", () => {
    const session = makeSession({
      blocks: [
        makeBlock("b1", "section", { heading: "A", content: "" }),
        makeBlock("b2", "section", { heading: "B", content: "" }),
      ],
    })
    const result = executeTool("removeBlock", { blockId: "b1" }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect(session.blocks).toHaveLength(1)
    expect((session.blocks[0] as any).id).toBe("b2")
  })

  it("rejects non-existent blockId", () => {
    const session = makeSession({
      blocks: [makeBlock("b1", "section", { heading: "A", content: "" })],
    })
    const result = executeTool("removeBlock", { blockId: "nonexistent" }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/not found/i)
  })

  it("rejects empty blockId", () => {
    const session = makeSession({
      blocks: [makeBlock("b1", "section", { heading: "A", content: "" })],
    })
    const result = executeTool("removeBlock", { blockId: "" }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/requires valid blockId/i)
  })

  it("handles trailing commas in blockId", () => {
    const session = makeSession({
      blocks: [makeBlock("b1", "section", { heading: "A", content: "" })],
    })
    const result = executeTool("removeBlock", { blockId: "b1," }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect(session.blocks).toHaveLength(0)
  })

  it("rejects 'undefined' string as blockId", () => {
    const session = makeSession({
      blocks: [makeBlock("b1", "section", { heading: "A", content: "" })],
    })
    const result = executeTool("removeBlock", { blockId: "undefined" }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/requires valid blockId/i)
  })
})

// ─── reorderBlocks ───────────────────────────────────────────────────────

describe("executeTool — reorderBlocks", () => {
  it("reorders blocks according to provided IDs", () => {
    const session = makeSession({
      blocks: [
        makeBlock("b1", "section", { heading: "A", content: "" }),
        makeBlock("b2", "section", { heading: "B", content: "" }),
        makeBlock("b3", "section", { heading: "C", content: "" }),
      ],
    })
    const result = executeTool("reorderBlocks", {
      blockIds: ["b3", "b1", "b2"],
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect((session.blocks[0] as any).id).toBe("b3")
    expect((session.blocks[1] as any).id).toBe("b1")
    expect((session.blocks[2] as any).id).toBe("b2")
  })

  it("handles empty/null blockIds gracefully", () => {
    const session = makeSession({
      blocks: [makeBlock("b1", "section", { heading: "A", content: "" })],
    })
    const result = executeTool("reorderBlocks", {}, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
  })

  it("rejects missing block IDs", () => {
    const session = makeSession({
      blocks: [
        makeBlock("b1", "section", { heading: "A", content: "" }),
        makeBlock("b2", "section", { heading: "B", content: "" }),
      ],
    })
    const result = executeTool("reorderBlocks", {
      blockIds: ["b1"],
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/missing/i)
  })

  it("rejects wrong number of IDs", () => {
    const session = makeSession({
      blocks: [
        makeBlock("b1", "section", { heading: "A", content: "" }),
        makeBlock("b2", "section", { heading: "B", content: "" }),
      ],
    })
    const result = executeTool("reorderBlocks", {
      blockIds: ["b1", "b2", "b3"],
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/but there are 2 blocks/i)
  })
})

// ─── setTitle ────────────────────────────────────────────────────────────

describe("executeTool — setTitle", () => {
  it("sets a valid title", () => {
    const session = makeSession()
    const result = executeTool("setTitle", { title: "My Lab Report" }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect(session.title).toBe("My Lab Report")
  })

  it("rejects empty title", () => {
    const session = makeSession()
    const result = executeTool("setTitle", { title: "" }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/non-empty/)
  })

  it("rejects generic title", () => {
    const session = makeSession()
    const result = executeTool("setTitle", { title: "Document" }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/generic/i)
  })
})

// ─── setPdfOption ────────────────────────────────────────────────────────

describe("executeTool — setCover", () => {
  it("creates and enables a cover page", () => {
    const session = makeSession()
    const result = executeTool("setCover", {
      enabled: true,
      title: "My Thesis",
      author: "Ada",
      variant: "academic",
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    const cover = (session.pdfOptions as any).coverPage
    expect(cover.enabled).toBe(true)
    expect(cover.title).toBe("My Thesis")
    expect(cover.author).toBe("Ada")
    expect(cover.variant).toBe("academic")
    expect(result.state?.pdfOptions).toBe(session.pdfOptions)
  })

  it("merges partial updates without dropping existing fields", () => {
    const session = makeSession()
    executeTool("setCover", { title: "T", author: "A" }, session, EMPTY_INITIAL_BLOCKS)
    const second = executeTool("setCover", { subject: "Physics", lines: [{ label: "L", value: "V" }] }, session, EMPTY_INITIAL_BLOCKS)
    expect(second.success).toBe(true)
    const cover = (session.pdfOptions as any).coverPage
    expect(cover.title).toBe("T")
    expect(cover.author).toBe("A")
    expect(cover.subject).toBe("Physics")
    expect(cover.lines).toEqual([{ label: "L", value: "V" }])
  })

  it("disables the cover page while keeping its data", () => {
    const session = makeSession()
    executeTool("setCover", { title: "T" }, session, EMPTY_INITIAL_BLOCKS)
    executeTool("setCover", { enabled: false }, session, EMPTY_INITIAL_BLOCKS)
    const cover = (session.pdfOptions as any).coverPage
    expect(cover.enabled).toBe(false)
    expect(cover.title).toBe("T")
  })

  it("rejects an invalid variant", () => {
    const session = makeSession()
    const result = executeTool("setCover", { title: "T", variant: "wild" }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/variant/i)
  })

  it("rejects more than 20 custom lines", () => {
    const session = makeSession()
    const lines = Array.from({ length: 21 }, (_, i) => ({ label: `L${i}`, value: "V" }))
    const result = executeTool("setCover", { title: "T", lines }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
  })

  it("rejects enabling without any title", () => {
    const session = makeSession()
    const result = executeTool("setCover", { enabled: true }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/title/i)
  })

  it("replays legacy addBlock(type:'cover') calls as setCover", () => {
    const session = makeSession()
    const result = executeTool("addBlock", {
      type: "cover",
      data: { title: "Legacy Cover", author: "Old Session" },
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect((session.blocks as any[]).some((b) => b.type === "cover")).toBe(false)
    expect((session.pdfOptions as any).coverPage.title).toBe("Legacy Cover")
  })
})

describe("executeTool — setPdfOption", () => {
  it("sets a single option via key+value", () => {
    const session = makeSession()
    const result = executeTool("setPdfOption", {
      key: "pageNumbers",
      value: "false",
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect(session.pdfOptions.pageNumbers).toBe(false)
  })

  it("sets multiple options via options object", () => {
    const session = makeSession()
    const result = executeTool("setPdfOption", {
      options: { pageNumbers: "false", margin: "wide", header: "My Header" },
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect(session.pdfOptions.pageNumbers).toBe(false)
    expect(session.pdfOptions.margin).toBe("wide")
    expect(session.pdfOptions.header).toBe("My Header")
  })

  it("sets lineNumbers via options", () => {
    const session = makeSession()
    const result = executeTool("setPdfOption", {
      options: { lineNumbers: "true", pageNumbers: "false" },
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect(session.pdfOptions.lineNumbers).toBe(true)
    expect(session.pdfOptions.pageNumbers).toBe(false)
  })

  it("parses numeric values", () => {
    const session = makeSession()
    const result = executeTool("setPdfOption", {
      key: "pageNumberStart",
      value: "3",
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect(session.pdfOptions.pageNumberStart).toBe(3)
  })

  it("returns error for empty options", () => {
    const session = makeSession()
    const result = executeTool("setPdfOption", {}, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/key\+value or options/i)
  })

  it("merges with existing pdfOptions", () => {
    const session = makeSession({ pdfOptions: { pageNumbers: true, margin: "normal" } })
    const result = executeTool("setPdfOption", {
      key: "margin",
      value: "wide",
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect(session.pdfOptions.pageNumbers).toBe(true)
    expect(session.pdfOptions.margin).toBe("wide")
  })
})

// ─── selectTemplate ──────────────────────────────────────────────────────

describe("executeTool — selectTemplate", () => {
  it("applies template to empty document", () => {
    const session = makeSession()
    const result = executeTool("selectTemplate", {
      templateId: "lab-report",
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect(session.blocks.length).toBeGreaterThan(0)
  })

  it("rejects invalid template ID", () => {
    const session = makeSession()
    const result = executeTool("selectTemplate", {
      templateId: "invalid-template",
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/invalid/i)
  })

  it("rejects template if document has content blocks", () => {
    const session = makeSession({
      blocks: [makeBlock("b1", "section", { heading: "A", content: "Some content" })],
    })
    const result = executeTool("selectTemplate", {
      templateId: "lab-report",
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/existing content/i)
  })

  it("allows template when only hr/pagebreak blocks exist", () => {
    const session = makeSession({
      blocks: [makeBlock("b1", "hr", {}), makeBlock("b2", "pagebreak", {})],
    })
    const result = executeTool("selectTemplate", {
      templateId: "research-paper",
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect(session.blocks.length).toBeGreaterThan(0)
  })
})

// ─── compileDocument ─────────────────────────────────────────────────────

describe("executeTool — compileDocument", () => {
  it("sets session status to waiting", () => {
    const session = makeSession()
    const result = executeTool("compileDocument", {
      reasoning: "Compile check",
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect(session.status).toBe("waiting")
  })
})

// ─── showChanges ─────────────────────────────────────────────────────────

describe("executeTool — showChanges", () => {
  it("reports no changes when nothing changed", () => {
    const blocks = [makeBlock("b1", "section", { heading: "A", content: "" })]
    const session = makeSession({ blocks: [...blocks] })
    const initial = JSON.stringify(blocks)
    const result = executeTool("showChanges", { reasoning: "Check" }, session, initial)
    expect(result.success).toBe(true)
    expect(result.state?.diff).toContain("no changes")
  })

  it("detects added blocks", () => {
    const initialBlocks = [makeBlock("b1", "section", { heading: "A", content: "" })]
    const session = makeSession({ blocks: [...initialBlocks] })
    session.blocks.push(makeBlock("b2", "code", { language: "python", code: "x = 1" }))
    const result = executeTool("showChanges", { reasoning: "Check" }, session, JSON.stringify(initialBlocks))
    expect(result.success).toBe(true)
    expect(result.state?.diff).toContain("Added")
  })

  it("detects removed blocks", () => {
    const initialBlocks = [
      makeBlock("b1", "section", { heading: "A", content: "" }),
      makeBlock("b2", "section", { heading: "B", content: "" }),
    ]
    const session = makeSession({ blocks: [initialBlocks[0]] })
    const result = executeTool("showChanges", { reasoning: "Check" }, session, JSON.stringify(initialBlocks))
    expect(result.success).toBe(true)
    expect(result.state?.diff).toContain("Removed")
  })

  it("detects modified blocks", () => {
    const initialBlocks = [makeBlock("b1", "section", { heading: "A", content: "Old" })]
    const session = makeSession({ blocks: [makeBlock("b1", "section", { heading: "A", content: "New" })] })
    const result = executeTool("showChanges", { reasoning: "Check" }, session, JSON.stringify(initialBlocks))
    expect(result.success).toBe(true)
    expect(result.state?.diff).toContain("Modified")
  })

  it("detects reordered blocks", () => {
    const initialBlocks = [
      makeBlock("b1", "section", { heading: "A", content: "" }),
      makeBlock("b2", "section", { heading: "B", content: "" }),
    ]
    const session = makeSession({ blocks: [initialBlocks[1], initialBlocks[0]] })
    const result = executeTool("showChanges", { reasoning: "Check" }, session, JSON.stringify(initialBlocks))
    expect(result.success).toBe(true)
    expect(result.state?.diff).toContain("Reordered")
  })
})

// ─── readBlocks ──────────────────────────────────────────────────────────

describe("executeTool — readBlocks", () => {
  it("returns all blocks when no filters", () => {
    const session = makeSession({
      blocks: [
        makeBlock("b1", "section", { heading: "A", content: "" }),
        makeBlock("b2", "code", { language: "python", code: "x = 1" }),
      ],
    })
    const result = executeTool("readBlocks", {}, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect(result.state?.blocks).toHaveLength(2)
  })

  it("filters by IDs", () => {
    const session = makeSession({
      blocks: [
        makeBlock("b1", "section", { heading: "A", content: "" }),
        makeBlock("b2", "section", { heading: "B", content: "" }),
      ],
    })
    const result = executeTool("readBlocks", { ids: ["b1"] }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect(result.state?.blocks).toHaveLength(1)
    expect((result.state?.blocks as any[])[0].id).toBe("b1")
  })

  it("filters by type", () => {
    const session = makeSession({
      blocks: [
        makeBlock("b1", "section", { heading: "A", content: "" }),
        makeBlock("b2", "image", { caption: "C", preview: "data", width: "100%", alignment: "center", borderRadius: 0 }),
      ],
    })
    const result = executeTool("readBlocks", { type: "image" }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect(result.state?.blocks).toHaveLength(1)
    expect((result.state?.blocks as any[])[0].type).toBe("image")
  })

  it("filters by text search", () => {
    const session = makeSession({
      blocks: [
        makeBlock("b1", "section", { heading: "Introduction", content: "Text" }),
        makeBlock("b2", "section", { heading: "Conclusion", content: "More" }),
      ],
    })
    const result = executeTool("readBlocks", { search: "Intro" }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect(result.state?.blocks).toHaveLength(1)
  })

  it("strips preview and file from returned data", () => {
    const session = makeSession({
      blocks: [
        makeBlock("b1", "image", { caption: "C", preview: "base64data", file: {} as any, width: "100%", alignment: "center", borderRadius: 0 }),
      ],
    })
    const result = executeTool("readBlocks", {}, session, EMPTY_INITIAL_BLOCKS)
    const block = (result.state?.blocks as any[])[0]
    expect(block.data.preview).toBeUndefined()
    expect(block.data.file).toBeUndefined()
    expect(block.data.caption).toBe("C")
  })

  it("adds staleness hint for images without descriptionTimestamp", () => {
    const session = makeSession({
      blocks: [
        makeBlock("b1", "image", { caption: "C", preview: "data", width: "100%", alignment: "center", borderRadius: 0 }),
      ],
    })
    const result = executeTool("readBlocks", {}, session, EMPTY_INITIAL_BLOCKS)
    const block = (result.state?.blocks as any[])[0]
    expect(block.data._hint).toBeDefined()
  })

  it("empty IDs array returns all blocks (no-op filter)", () => {
    const session = makeSession({
      blocks: [makeBlock("b1", "section", { heading: "A", content: "" })],
    })
    const result = executeTool("readBlocks", { ids: [] }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect(result.state?.blocks).toHaveLength(1)
  })
})

// ─── readBlock ───────────────────────────────────────────────────────────

describe("executeTool — readBlock", () => {
  it("returns a single block by ID", () => {
    const session = makeSession({
      blocks: [makeBlock("b1", "section", { heading: "A", content: "Text" })],
    })
    const result = executeTool("readBlock", { id: "b1" }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect((result.state?.block as any).id).toBe("b1")
    expect((result.state?.block as any).data.heading).toBe("A")
  })

  it("returns error for missing block", () => {
    const session = makeSession()
    const result = executeTool("readBlock", { id: "nonexistent" }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/not found/i)
  })

  it("strips preview and file from returned data", () => {
    const session = makeSession({
      blocks: [makeBlock("b1", "image", { caption: "C", preview: "data", file: {} as any, width: "100%", alignment: "center", borderRadius: 0 })],
    })
    const result = executeTool("readBlock", { id: "b1" }, session, EMPTY_INITIAL_BLOCKS)
    const block = result.state?.block as any
    expect(block.data.preview).toBeUndefined()
    expect(block.data.file).toBeUndefined()
  })
})

// ─── askUser ─────────────────────────────────────────────────────────────

describe("executeTool — askUser", () => {
  it("sets session status to waiting", () => {
    const session = makeSession()
    const result = executeTool("askUser", { question: "What color?" }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect(session.status).toBe("waiting")
  })

  it("returns a questionId", () => {
    const session = makeSession()
    const result = executeTool("askUser", { question: "Pick one", options: ["A", "B"] }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect(result.state?.questionId).toBeTruthy()
  })

  it("preserves provided questionId", () => {
    const session = makeSession()
    const result = executeTool("askUser", { question: "Q?", questionId: "custom-id" }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
    expect(result.state?.questionId).toBe("custom-id")
  })
})

// ─── complete ────────────────────────────────────────────────────────────

describe("executeTool — complete", () => {
  it("rejects complete when no edits were made", () => {
    const session = makeSession({
      blocks: [makeBlock("b1", "section", { heading: "A", content: "" })],
      messages: [{ role: "user", content: "add a code block" }],
    })
    const result = executeTool("complete", {
      changesMade: [],
      validation: "ok",
      message: "Done",
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/without executing/i)
  })

  it("succeeds when edits were made in this turn", () => {
    const session = makeSession({
      messages: [{ role: "user", content: "add a code block" }],
    })
    session.messages.push({
      role: "assistant",
      content: [{ type: "tool-call", toolCallId: "tc1", toolName: "addBlock", input: { type: "code" } }],
    })
    // After tool call, addBlock was called which changes blocks
    session.blocks.push(makeBlock("b1", "code", { language: "python", code: "x = 1" }))
    const initial = JSON.stringify([])
    const result = executeTool("complete", {
      changesMade: ["Added code block"],
      validation: "All good",
      message: "Done",
      _docEditedInTurn: true,
    }, session, initial)
    expect(result.success).toBe(true)
    expect(session.status).toBe("complete")
  })

  it("detects edits from history even without _docEditedInTurn flag", () => {
    const session = makeSession({
      messages: [
        { role: "user", content: "add a code block" },
        {
          role: "assistant",
          content: [{ type: "tool-call", toolCallId: "tc1", toolName: "addBlock", input: { type: "code" } }],
        },
      ],
      blocks: [makeBlock("b1", "code", { language: "python", code: "x = 1" })],
    })
    const initial = JSON.stringify([])
    const result = executeTool("complete", {
      changesMade: ["Added code block"],
      validation: "ok",
      message: "Done",
    }, session, initial)
    expect(result.success).toBe(true)
  })

  it("rejects complete when edits only exist before _turnStartIndex", () => {
    const session = makeSession({
      messages: [
        { role: "user", content: "add a code block" },
        {
          role: "assistant",
          content: [{ type: "tool-call", toolCallId: "tc1", toolName: "addBlock", input: { type: "code" } }],
        },
        { role: "user", content: "SYSTEM: Tool reported error" },
      ],
      blocks: [makeBlock("b1", "code", { language: "python", code: "x = 1" })],
    })
    // _turnStartIndex points past the editing messages, simulating a new turn
    const result = executeTool("complete", {
      changesMade: [],
      validation: "ok",
      message: "Done",
      _turnStartIndex: 2,
    }, session, "[]")
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/without executing/i)
  })

  it("succeeds when edits are within _turnStartIndex window", () => {
    const session = makeSession({
      messages: [
        { role: "user", content: "old request" },
        {
          role: "assistant",
          content: [{ type: "tool-call", toolCallId: "tc0", toolName: "setTitle", input: { title: "Old" } }],
        },
        { role: "user", content: "new request" },
        {
          role: "assistant",
          content: [{ type: "tool-call", toolCallId: "tc1", toolName: "addBlock", input: { type: "section" } }],
        },
      ],
      blocks: [makeBlock("b1", "section", { heading: "New", content: "" })],
    })
    // _turnStartIndex=2 means only messages from index 2 onward count (the current turn)
    const result = executeTool("complete", {
      changesMade: ["Added section"],
      validation: "ok",
      message: "Done",
      _turnStartIndex: 2,
    }, session, "[]")
    expect(result.success).toBe(true)
  })

  it("succeeds for greeting/query even without edits", () => {
    const session = makeSession({
      messages: [{ role: "user", content: "thanks" }],
    })
    const result = executeTool("complete", {
      changesMade: [],
      validation: "ok",
      message: "You're welcome",
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(true)
  })

  it("rejects when images are missing without remove intent", () => {
    const session = makeSession({
      messages: [{ role: "user", content: "update the title" }],
      blocks: [makeBlock("b1", "section", { heading: "A", content: "" })],
    })
    const initialBlocks = [
      makeBlock("img1", "image", { caption: "C", preview: "data", width: "100%", alignment: "center", borderRadius: 0 }),
    ]
    session.messages.push({
      role: "assistant",
      content: [{ type: "tool-call", toolCallId: "tc1", toolName: "setTitle", input: { title: "New" } }],
    })
    const initial = JSON.stringify(initialBlocks)
    const result = executeTool("complete", {
      changesMade: [],
      validation: "ok",
      message: "Done",
      _docEditedInTurn: true,
    }, session, initial)
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/image.*missing/i)
  })

  it("allows image removal with explicit remove intent", () => {
    const session = makeSession({
      messages: [{ role: "user", content: "delete all images from the document" }],
      blocks: [],
    })
    const initialBlocks = [
      makeBlock("img1", "image", { caption: "C", preview: "data", width: "100%", alignment: "center", borderRadius: 0 }),
    ]
    session.messages.push({
      role: "assistant",
      content: [{ type: "tool-call", toolCallId: "tc1", toolName: "removeBlock", input: { blockId: "img1" } }],
    })
    const initial = JSON.stringify(initialBlocks)
    const result = executeTool("complete", {
      changesMade: ["Removed images"],
      validation: "ok",
      message: "Done",
      _docEditedInTurn: true,
    }, session, initial)
    expect(result.success).toBe(true)
  })
})

// ─── escaped newlines validation ─────────────────────────────────────────

describe("executeTool — escaped newlines validation", () => {
  it("rejects literal \\n in code blocks (setBlocks)", () => {
    const session = makeSession()
    const result = executeTool("setBlocks", {
      reasoning: "test",
      blocks: [{
        id: "c1",
        type: "code",
        data: { language: "python", code: "print('hello')\\nprint('world')".repeat(5) },
      }],
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/SYSTEM ERROR/)
  })

  it("rejects literal \\n in code blocks (addBlock)", () => {
    const session = makeSession()
    const result = executeTool("addBlock", {
      reasoning: "test",
      type: "code",
      data: { language: "python", code: "x = 1\\ny = 2".repeat(10) },
    }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/SYSTEM ERROR/)
  })
})

// ─── metadata on result ──────────────────────────────────────────────────

describe("executeTool — result metadata", () => {
  it("includes toolName in result", () => {
    const session = makeSession()
    const result = executeTool("setTitle", { title: "Hello" }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.toolName).toBe("setTitle")
  })

  it("includes success flag", () => {
    const session = makeSession()
    expect(executeTool("setTitle", { title: "" }, session, EMPTY_INITIAL_BLOCKS).success).toBe(false)
    expect(executeTool("setTitle", { title: "Hello" }, session, EMPTY_INITIAL_BLOCKS).success).toBe(true)
  })

  it("includes state on success for editing tools", () => {
    const session = makeSession()
    const result = executeTool("setTitle", { title: "Hello" }, session, EMPTY_INITIAL_BLOCKS)
    expect(result.state).toBeDefined()
  })
})
