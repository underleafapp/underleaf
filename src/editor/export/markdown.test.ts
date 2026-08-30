import { describe, expect, it, vi } from "vitest"

// @platejs/math ships an ESM chunk whose top-level katex CSS import cannot be
// loaded natively by Node under Vitest (see compose.test.tsx). The markdown
// rules stub keeps that chunk out of the graph; these tests do not exercise
// math rendering beyond serialization metadata.
vi.mock("@platejs/math", async () => {
  const { createSlatePlugin } = await import("platejs")
  const stub = (key: string) => createSlatePlugin({ key })
  return {
    BaseEquationPlugin: stub("equation"),
    BaseInlineEquationPlugin: stub("inline_equation"),
    MathRules: { markdown: () => [] },
    insertEquation: vi.fn(),
    insertInlineEquation: vi.fn(),
    getEquationHtml: () => "",
  }
})

vi.mock("@/lib/upload-service", () => ({
  uploadWithRetry: vi.fn(),
}))

import { goldenDocumentValue } from "./golden-document"
import { ensureContentIds, importMarkdownToPlateValue, markdownPasteToPlateValue, markdownToPlateValue, materializeMarkdownImages, MarkdownAssetError, plateToMarkdown } from "./markdown"
import { uploadWithRetry } from "@/lib/upload-service"

describe("plateToMarkdown", () => {
  const md = plateToMarkdown(goldenDocumentValue)

  it("serializes headings, marks, links and inline code", () => {
    expect(md).toContain("# Golden document")
    expect(md).toContain("## Lists")
    expect(md).toContain("**bold**")
    expect(md).toContain("_italic_")
    expect(md).toContain("`inline-code`")
    expect(md).toContain("[link](https://underleaf.dev)")
  })

  it("serializes flat lists, todos and nesting depth", () => {
    expect(md).toContain("* Bullet one")
    expect(md).toMatch(/^\s+\* Nested bullet$/m)
    expect(md).toContain("1. Numbered step")
    expect(md).toContain("* [x] Shipped task")
    expect(md).toContain("* [ ] Open task")
  })

  it("serializes quote, code fences, tables and images", () => {
    expect(md).toContain("> A quoted line.")
    expect(md).toContain("```ts")
    expect(md).toContain("const doc = editor.children")
    expect(md).toMatch(/^\| -+ \| -+ \|$/m)
    expect(md).toContain("Round trip")
    expect(md).toContain("![](https://underleaf.dev/assets/figure.png)")
    expect(md).toContain("***")
  })

  it("serializes block math and falls back to MDX for callouts", () => {
    expect(md).toContain("$$\nE = mc^2\n$$")
    expect(md).toContain("$a^2 + b^2 = c^2$")
    expect(md).toContain("<callout")
  })

  it("is idempotent on the core markdown-mappable subset", () => {
    const byId = new Map(goldenDocumentValue.map((node) => [node.id, node]))
    const core = [
      "golden-h1",
      "golden-p-marks",
      "golden-ul-1",
      "golden-ul-2",
      "golden-ul-3",
      "golden-ol-1",
      "golden-todo-1",
      "golden-todo-2",
      "golden-quote",
      "golden-hr",
      "golden-image",
      "golden-code",
      "golden-table",
    ].map((id) => byId.get(id)!)
    const first = plateToMarkdown(core)
    const second = plateToMarkdown(markdownToPlateValue(first))
    expect(second).toBe(first)
  })

  it("keeps editable drawing, Mermaid, and chart data in explicit custom blocks", () => {
    const value = [
      { id: "drawing", type: "drawing", caption: "Sketch", strokes: [{ id: 1, pen: "pen", color: "#000", size: 2, opacity: 1, points: [[0, 0, 1]] }], children: [{ text: "" }] },
      { id: "mermaid", type: "mermaid", source: "flowchart LR\nA-->B", theme: "dark", children: [{ text: "" }] },
      { id: "chart", type: "barchart", title: "Results", labels: ["A"], datasets: [{ label: "Series", data: [2] }], children: [{ text: "" }] },
    ] as any

    const markdown = plateToMarkdown(value)
    const decoded = markdownToPlateValue(markdown) as Array<Record<string, unknown>>

    expect(markdown).toContain("<underleaf-drawing data-underleaf=")
    expect(markdown).toContain("<underleaf-mermaid data-underleaf=")
    expect(markdown).toContain("<underleaf-barchart data-underleaf=")
    expect(markdown).not.toContain("```drawing")
    expect(decoded).toMatchObject(value)
  })
})

describe("markdownToPlateValue", () => {
  it("deserializes headings and inline marks into Plate nodes", () => {
    const value = markdownToPlateValue(
      "# Title\n\nHello **world** and `code`.",
    )
    expect(value[0]).toMatchObject({ type: "h1", children: [{ text: "Title" }] })
    const p = value[1] as { type: string; children: Array<Record<string, unknown>> }
    expect(p.type).toBe("p")
    expect(p.children.some((c) => c.bold === true && c.text === "world")).toBe(true)
    expect(p.children.some((c) => c.code === true && c.text === "code")).toBe(true)
  })

  it("materializes remote Markdown images into the new draft", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      blob: async () => new Blob(["image"], { type: "image/png" }),
    } as Response)
    vi.mocked(uploadWithRetry).mockResolvedValue({
      url: "/api/uploads/markdown-image",
      contentType: "image/png",
      key: "markdown-image",
    })
    const value = markdownToPlateValue("![Remote](https://example.test/figure.png)")

    await materializeMarkdownImages(value, "draft-markdown")

    expect(fetchMock).toHaveBeenCalledWith("https://example.test/figure.png", expect.objectContaining({ signal: undefined }))
    expect(uploadWithRetry).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ name: "figure.png", type: "image/png" }),
      expect.objectContaining({ draftId: "draft-markdown", type: "draft-image" }),
    )
    expect((value[0] as any).url).toBe("/api/uploads/markdown-image")
    fetchMock.mockRestore()
    vi.mocked(uploadWithRetry).mockReset()
  })

  it("rejects unresolved relative Markdown image paths with an actionable error", async () => {
    const value = markdownToPlateValue("![Local](figures/figure.png)")
    await expect(materializeMarkdownImages(value, "draft-markdown")).rejects.toBeInstanceOf(MarkdownAssetError)
  })

  it("deserializes lists and links into the canonical flat list model", () => {
    const value = markdownToPlateValue(
      "- [Plate](https://platejs.org)\n- Second",
    )
    expect(value.length).toBeGreaterThanOrEqual(2)
    const first = value[0] as {
      type: string
      listStyleType?: string
      indent?: number
      children: Array<Record<string, unknown>>
    }
    expect(first.type).toBe("p")
    expect(first.listStyleType).toBe("disc")
    expect(first.indent).toBe(1)
    const linkChild = first.children.find((c) => c.type === "a") as
      | { url: string; children: Array<{ text: string }> }
      | undefined
    expect(linkChild?.url).toBe("https://platejs.org")
  })

  it("deserializes GFM, code, images, math, and footnotes", () => {
    const value = markdownToPlateValue(
      "~~strike~~\n\n```ts\nconst x = 1\n```\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n![alt](/images/a.png)\n\n$E=mc^2$\n\nText[^1]\n\n[^1]: Note",
    ) as Array<Record<string, any>>
    expect(value.some((node) => node.type === "code_block")).toBe(true)
    expect(value.some((node) => node.type === "table")).toBe(true)
    expect(value.some((node) => node.type === "img")).toBe(true)
    expect(value.every((node) => typeof node.id === "string" && node.id.length > 0)).toBe(true)
  })

  it("deserializes block callouts with rich nested Markdown content", () => {
    const value = markdownToPlateValue('<callout variant="tip">\n\n**Tip:** formatted\n\n- one\n- two\n\n</callout>') as Array<Record<string, any>>
    const callout = value.find((node) => node.type === "callout")
    expect(callout).toMatchObject({ type: "callout", variant: "tip" })
    expect(callout?.children.some((child: any) => child.type === "p" && child.children.some((leaf: any) => leaf.bold))).toBe(true)
    expect(callout?.children.some((child: any) => child.listStyleType === "disc")).toBe(true)
  })
})

describe("markdownPasteToPlateValue", () => {
  it("converts clearly structured Markdown and assigns identities that cannot collide with the document", () => {
    const value = markdownPasteToPlateValue(
      "# Pasted plan\n\n- first\n- second\n\n| A | B |\n|---|---|\n| 1 | 2 |",
      ["existing-id"],
    )
    expect(value).not.toBeNull()
    expect(value?.some((node) => node.type === "h1")).toBe(true)
    expect(value?.some((node) => node.type === "table")).toBe(true)
    const ids = value?.map((node) => node.id) ?? []
    expect(ids).not.toContain("existing-id")
    expect(new Set(ids).size).toBe(ids.length)
  })

  it("does not reinterpret ambiguous text or unsafe MDX/HTML paste", () => {
    expect(markdownPasteToPlateValue("# single line", [])).toBeNull()
    expect(markdownPasteToPlateValue("import Component from './component'\n\n# Heading", [])).toBeNull()
    expect(markdownPasteToPlateValue("<script>alert(1)</script>\n\n# Heading", [])).toBeNull()
  })

  it("uses the same materializing import path for Markdown files", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      blob: async () => new Blob(["image"], { type: "image/png" }),
    } as Response)
    vi.mocked(uploadWithRetry).mockResolvedValue({
      url: "/api/uploads/imported-markdown-image",
      contentType: "image/png",
      key: "markdown-image",
    })

    const value = await importMarkdownToPlateValue("# Imported\n\n![Image](https://example.test/figure.png)", "draft-import")

    expect(value[0]).toMatchObject({ type: "h1" })
    expect(value.some((node) => (node as { url?: string }).url === "/api/uploads/imported-markdown-image")).toBe(true)
    fetchMock.mockRestore()
    vi.mocked(uploadWithRetry).mockReset()
  })
})

describe("ensureContentIds", () => {
  it("normalizes empty and malformed values to editable paragraph nodes", () => {
    expect(ensureContentIds([])).toEqual([{ id: expect.any(String), type: "p", children: [{ text: "" }] }])
    expect(ensureContentIds(null as any)).toEqual([{ id: expect.any(String), type: "p", children: [{ text: "" }] }])
    expect(ensureContentIds([null, 4, { id: "", type: "", children: [] }] as any)).toEqual([
      { id: expect.any(String), type: "p", children: [{ text: "" }] },
      { id: expect.any(String), type: "p", children: [{ text: "" }] },
      { id: expect.any(String), type: "p", children: [{ text: "" }] },
    ])
  })

  it("preserves valid identity and child content", () => {
    const value = ensureContentIds([{ id: "stable", type: "h1", children: [{ text: "Title" }] }] as any)
    expect(value).toEqual([{ id: "stable", type: "h1", children: [{ text: "Title" }] }])
  })
})
