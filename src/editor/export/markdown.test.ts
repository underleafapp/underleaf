import { describe, expect, it, vi } from "vitest"

// @platejs/math ships an ESM chunk whose top-level katex CSS import cannot be
// loaded natively by Node under Vitest (see the editor-route smoke tests). The markdown
// rules stub keeps that chunk out of the graph; these tests do not exercise
// math rendering beyond serialization metadata.
vi.mock("@platejs/math", async () => {
  const { createSlatePlugin } = await import("@platejs/core")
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

import { ensureContentIds } from "@underleaf/document-core"
import { importMarkdownToPlateValue, markdownPasteToPlateValue, markdownToPlateValue, materializeMarkdownImages, MarkdownAssetError, plateToMarkdown } from "./markdown"
import { uploadWithRetry } from "@/lib/upload-service"
import { createMarkdownCodec } from "@underleaf/document-export/markdown"
import { HEADLESS_STATIC_EDITOR_KIT } from "@underleaf/document-export/headless-editor-kit"
import { MarkdownPluginConfig } from "@underleaf/document-export/markdown-plugin"

const testDocumentValue = [
  { id: "test-h1", type: "h1", children: [{ text: "Golden document" }] },
  {
    id: "test-marks",
    type: "p",
    children: [
      { text: "Plain " },
      { text: "bold", bold: true },
      { text: ", " },
      { text: "italic", italic: true },
      { text: ", " },
      { text: "inline-code", code: true },
      { text: ", plus a " },
      { type: "a", url: "https://underleaf.dev", target: "_blank", children: [{ text: "link" }] },
    ],
  },
  { id: "test-h2-lists", type: "h2", children: [{ text: "Lists" }] },
  { id: "test-ul-1", type: "p", indent: 1, listStyleType: "disc", children: [{ text: "Bullet one" }] },
  { id: "test-ul-2", type: "p", indent: 2, listStyleType: "disc", children: [{ text: "Nested bullet" }] },
  { id: "test-ul-3", type: "p", indent: 1, listStyleType: "disc", children: [{ text: "Bullet two" }] },
  { id: "test-ol", type: "p", indent: 1, listStyleType: "decimal", children: [{ text: "Numbered step" }] },
  { id: "test-todo-1", type: "p", indent: 1, listStyleType: "todo", checked: true, children: [{ text: "Shipped task" }] },
  { id: "test-todo-2", type: "p", indent: 1, listStyleType: "todo", checked: false, children: [{ text: "Open task" }] },
  { id: "test-quote", type: "blockquote", children: [{ type: "p", children: [{ text: "A quoted line." }] }] },
  { id: "test-callout", type: "callout", icon: "💡", backgroundColor: "#f6f8fa", children: [{ type: "p", children: [{ text: "A callout." }] }] },
  { id: "test-hr", type: "hr", children: [{ text: "" }] },
  { id: "test-image", type: "img", url: "https://underleaf.dev/assets/figure.png", children: [{ text: "" }] },
  { id: "test-code", type: "code_block", lang: "ts", children: [{ type: "code_line", children: [{ text: "const doc = editor.children" }] }, { type: "code_line", children: [{ text: "save(doc)" }] }] },
  {
    id: "test-table",
    type: "table",
    children: [{
      id: "test-row-1",
      type: "tr",
      children: [
        { id: "test-th-1", type: "th", children: [{ type: "p", children: [{ text: "Format" }] }] },
        { id: "test-th-2", type: "th", children: [{ type: "p", children: [{ text: "Round trip" }] }] },
      ],
    }],
  },
  { id: "test-equation", type: "equation", texExpression: "E = mc^2", children: [{ text: "" }] },
  { id: "test-inline-equation", type: "p", children: [{ text: "Math " }, { type: "inline_equation", texExpression: "a^2 + b^2 = c^2", children: [{ text: "" }] }] },
] as any

describe("plateToMarkdown", () => {
  const md = plateToMarkdown(testDocumentValue)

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
    const byId = new Map(testDocumentValue.map((node: any) => [node.id, node]))
    const core = [
      "test-h1",
      "test-marks",
      "test-ul-1",
      "test-ul-2",
      "test-ul-3",
      "test-ol",
      "test-todo-1",
      "test-todo-2",
      "test-quote",
      "test-hr",
      "test-image",
      "test-code",
      "test-table",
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

  it("avoids a custom-node marker collision with literal user text", () => {
    const uuid = vi.spyOn(globalThis.crypto, "randomUUID").mockReturnValue("collision")
    try {
      const value = [
        { id: "text", type: "p", children: [{ text: "UNDERLEAFCUSTOMBLOCK00collision" }] },
        { id: "drawing", type: "drawing", strokes: [], children: [{ text: "" }] },
      ] as any
      const markdown = plateToMarkdown(value)
      expect(markdown).toContain("UNDERLEAFCUSTOMBLOCK00collision")
      expect(markdown).toContain("<underleaf-drawing data-underleaf=")
    } finally {
      uuid.mockRestore()
    }
  })

  it("substitutes variables in markdown export", () => {
    const value = [
      { id: "text-1", type: "p", children: [{ text: "Hello, {{user.name}}! Document version: {{doc-ver}}." }] },
    ] as any
    const md = plateToMarkdown(value, {
      variables: [
        { key: "user.name", value: "Antigravity" },
        { key: "doc-ver", value: "3.0" },
      ],
    })
    expect(md).toContain("Hello, Antigravity! Document version: 3.0.")
  })
})

describe("markdownToPlateValue", () => {
  it("preserves C source when MDX mistakes header paths for JSX", () => {
    const source = [
      "#include <stdio.h>",
      "#include <string.h>",
      "#include <sys/wait.h>",
      "#include <unistd.h>",
      "",
      "int main() {",
      "pid_t pid = fork();",
      "",
      "int fd[2];",
      "pipe(fd);",
      "",
      "// fd[0] read",
      "// fd[1] write",
      "",
      "if (pid == 0) {",
      "// reader doesnt need write end",
      "close(fd[1]);",
      "char buffer[100];",
      "```c",
      "read(fd[0], buffer, sizeof(buffer));",
      "printf(\"child received: %s\\n\", buffer);",
      "",
      "close(fd[0]);",
      "```",
      "",
      "} else {",
      "// writer doesnt need read end",
      "close(fd[0]);",
      "```cpp",
      "char msg[] = \"hello kiddo\";",
      "",
      "write(fd[1], msg, strlen(msg) + 1);",
      "close(fd[1]);",
      "wait(NULL);",
      "```",
      "",
      "}",
      "",
      "return 0;",
      "}",
    ].join("\n")
    const value = markdownToPlateValue(source) as Array<Record<string, any>>
    const flattenText = (node: any): string => {
      if (!node || typeof node !== "object") return ""
      if (Array.isArray(node)) return node.map(flattenText).join("\n")
      if (typeof node.text === "string") return node.text
      return flattenText(node.children)
    }
    const text = flattenText(value)

    expect(text).toContain("#include <stdio.h>")
    expect(text).toContain("#include <sys/wait.h>")
    expect(text).toContain("char msg[] = \"hello kiddo\";")
    expect(text).toContain("return 0;")
    expect(value.filter((node) => node.type === "code_block")).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "code_block", lang: "c" }),
        expect.objectContaining({ type: "code_block", lang: "cpp" }),
      ]),
    )
  })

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

  it("returns null when an existing-ID iterator fails during fragment preparation", () => {
    const unavailableIds: Iterable<string> = {
      [Symbol.iterator]() {
        throw new Error("document identity index unavailable")
      },
    }
    expect(markdownPasteToPlateValue("# Heading\n\n## Section", unavailableIds, { explicit: true })).toBeNull()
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
  it("wraps text returned by an explicit Markdown rule and validates the native result", () => {
    const codec = createMarkdownCodec({ plugins: [
      ...HEADLESS_STATIC_EDITOR_KIT,
      MarkdownPluginConfig.configure({ options: { rules: { p: { deserialize: () => ({ text: "Custom text rule" }) } } } }),
    ] })
    const value = codec.markdownToPlateValue("Input paragraph")
    expect(value).toEqual([{ id: expect.any(String), type: "p", children: [{ text: "Custom text rule" }] }])
    expect(codec.validate(value).success).toBe(true)
  })

  it("rejects paste output from a plugin that returns an inactive document family", () => {
    const codec = createMarkdownCodec({ plugins: [
      ...HEADLESS_STATIC_EDITOR_KIT,
      MarkdownPluginConfig.configure({ options: { rules: { p: { deserialize: () => ({ type: "inactive-family", children: [{ text: "Unsupported" }] }) } } } }),
    ] })
    expect(codec.markdownPasteToPlateValue("# Heading\n\nParagraph", [], { explicit: true })).toBeNull()
  })

  it("honors a caller's export filter when it excludes custom-block placeholders", () => {
    const codec = createMarkdownCodec({ plugins: [
      ...HEADLESS_STATIC_EDITOR_KIT,
      MarkdownPluginConfig.configure({ options: { allowedNodes: ["h1"] } }),
    ] })
    expect(codec.plateToMarkdown([{ id: "filtered-toggle", type: "toggle", children: [{ text: "Hidden" }] }])).toBe("")
  })

  it("restores adjacent custom blocks embedded in prose without losing surrounding text", () => {
    const encoded = btoa(JSON.stringify({ type: "toggle", children: [{ type: "p", children: [{ text: "Details" }] }] }))
    const tag = `<underleaf-toggle data-underleaf="${encoded}" />`
    const restored = markdownToPlateValue(`Before ${tag} between ${tag} after`)
    expect(restored.filter(node => node.type === "toggle")).toHaveLength(2)
    expect(JSON.stringify(restored)).toContain("Before")
    expect(JSON.stringify(restored)).toContain("between")
    expect(JSON.stringify(restored)).toContain("after")
  })
  it("keeps a paragraph whose only child is an inline element beside a custom block", () => {
    const encoded = btoa(JSON.stringify({ type: "toggle", children: [{ type: "p", children: [{ text: "Details" }] }] }))
    const restored = markdownToPlateValue(`<underleaf-toggle data-underleaf="${encoded}" />\n\n[Link](https://example.test)`)
    expect(restored.filter(node => node.type === "toggle")).toHaveLength(1)
    expect(JSON.stringify(restored)).toContain("https://example.test")
  })
  it("imports without materializing images when asked not to", async () => {
    const value = await importMarkdownToPlateValue("![Image](https://example.test/figure.png)", "draft-import", undefined, { materialize: false })
    expect(JSON.stringify(value)).toContain("https://example.test/figure.png")
  })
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

  it("preserves template variables and MDX expressions as literal text", () => {
    const value = markdownToPlateValue("Hello {{author}}, your score is {score + 10} today.")
    const text = (value[0] as any)?.children?.map((c: any) => c.text).join("")
    expect(text).toContain("{{author}}")
    expect(text).toContain("{score + 10}")
  })

  it("does not deserialize @mentions into unsupported mention nodes", () => {
    const value = markdownToPlateValue("Contact @octocat for more details.")
    expect(value.some((node: any) => node.type === "mention")).toBe(false)
    const text = (value[0] as any)?.children?.map((c: any) => c.text).join("")
    expect(text).toContain("@octocat")
  })

  it("round-trips toggle and pagebreak nodes through Markdown serialization", () => {
    const original = [
      { id: "toggle-1", type: "toggle", children: [{ type: "p", children: [{ text: "Hidden details" }] }] },
      { id: "pagebreak-1", type: "pagebreak", children: [{ text: "" }] },
    ]
    const md = plateToMarkdown(original as any)
    expect(md).toContain("<underleaf-toggle")
    expect(md).toContain("<underleaf-pagebreak")

    const roundTripped = markdownToPlateValue(md)
    expect(roundTripped.some((n: any) => n.type === "toggle")).toBe(true)
    expect(roundTripped.some((n: any) => n.type === "pagebreak")).toBe(true)
  })

  it("round-trips theorem blocks and rejects payloads that do not match their tag", () => {
    const theorem = { id: "thm-1", type: "theorem", kind: "lemma", title: "Key step", children: [{ type: "p", children: [{ text: "Statement." }] }] }
    const md = plateToMarkdown([theorem] as any)
    expect(md).toContain("<underleaf-theorem")
    const restored = markdownToPlateValue(md)
    expect(restored).toEqual([expect.objectContaining({ type: "theorem", kind: "lemma", title: "Key step" })])
    const encode = (node: unknown) => btoa(JSON.stringify(node))
    const wrongType = markdownToPlateValue(`<underleaf-theorem data-underleaf="${encode({ type: "toggle", children: [] })}" />`)
    expect(wrongType.some((n: any) => n.type === "toggle")).toBe(false)
    const noChildren = markdownToPlateValue(`<underleaf-theorem data-underleaf="${encode({ type: "theorem", kind: "lemma" })}" />`)
    expect(noChildren.some((n: any) => n.type === "theorem")).toBe(false)
    const unknownTag = markdownToPlateValue(`<underleaf-unknown data-underleaf="${encode({ children: [] })}" />`)
    expect(unknownTag.some((n: any) => Array.isArray(n.children) && n.type === undefined)).toBe(false)
  })

  it("round-trips custom nodes nested inside callouts", () => {
    const nested = [
      {
        id: "callout-1",
        type: "callout",
        icon: "💡",
        backgroundColor: "#f6f8fa",
        children: [
          { id: "toggle-nested", type: "toggle", children: [{ type: "p", children: [{ text: "Nested toggle" }] }] },
        ],
      },
    ]
    const md = plateToMarkdown(nested as any)
    expect(md).toContain("<underleaf-toggle")
    const deserialized = markdownToPlateValue(md)
    const callout = deserialized.find((n: any) => n.type === "callout")
    expect(callout?.children.some((c: any) => c.type === "toggle")).toBe(true)
  })

  it("keeps ordinary paragraphs around a restored custom block", () => {
    const source = [
      { id: "before-custom", type: "p", children: [{ text: "Before the diagram." }] },
      { id: "interleaved-diagram", type: "mermaid", source: "flowchart LR; A-->B", children: [{ text: "" }] },
      { id: "after-custom", type: "p", children: [{ text: "After the diagram." }] },
    ]

    const restored = markdownToPlateValue(plateToMarkdown(source as any)) as Array<Record<string, any>>
    expect(restored.map((node) => node.type)).toContain("mermaid")
    expect(restored.some((node) => node.children?.some((child: any) => child.text === "Before the diagram."))).toBe(true)
    expect(restored.some((node) => node.children?.some((child: any) => child.text === "After the diagram."))).toBe(true)
  })

  it("handles corrupted or invalid custom node payloads safely", () => {
    // Corrupted base64
    const mdCorrupted = '<underleaf-mermaid data-underleaf="!not-base64!" />'
    expect(() => markdownToPlateValue(mdCorrupted)).not.toThrow()

    // Invalid JSON schema
    const invalidJson = btoa(JSON.stringify({ type: "mermaid", source: 12345 }))
    const mdInvalidSchema = `<underleaf-mermaid data-underleaf="${invalidJson}" />`
    expect(() => markdownToPlateValue(mdInvalidSchema)).not.toThrow()

    // A valid JSON payload with the wrong top-level shape and an invalid
    // Mermaid payload with the right shape both remain visible as source.
    const notANode = `<underleaf-mermaid data-underleaf="${btoa("null")}" />`
    const invalidNode = `<underleaf-mermaid data-underleaf="${btoa(JSON.stringify({ type: "mermaid", source: 12345, children: [{ text: "" }] }))}" />`
    const flattened = markdownToPlateValue(`${notANode}\n\n${invalidNode}`)
      .flatMap((node) => (node as any).children ?? [])
      .map((leaf) => typeof leaf.text === "string" ? leaf.text : "")
      .join("\n")
    expect(flattened).toContain(notANode)
    expect(flattened).toContain(invalidNode)

    // Unknown node type error in serialization
    expect(() => plateToMarkdown([{ type: "unknown_custom", children: [{ text: "" }] }] as any)).not.toThrow()
  })

  it("does not restore escaped tags or confuse generated tokens with user text", () => {
    const toggle = { type: "toggle", children: [{ type: "p", children: [{ text: "Hidden" }] }] }
    const encodedToggle = btoa(JSON.stringify(toggle))
    const escapedTag = `<underleaf-toggle data-underleaf="${encodedToggle}" />`
    const escaped = markdownToPlateValue(`\\${escapedTag}`)
    expect(escaped.some((node) => node.type === "toggle")).toBe(false)
    expect(JSON.stringify(escaped)).toContain("underleaf-toggle")

    const uuid = vi.spyOn(globalThis.crypto, "randomUUID").mockReturnValue("collision")
    try {
      const tokenText = "UNDERLEAFCUSTOMTOKEN0collision"
      const restored = markdownToPlateValue(`${tokenText}\n\n${escapedTag}`)
      expect(JSON.stringify(restored)).toContain(tokenText)
      expect(restored.some((node) => node.type === "toggle")).toBe(true)
    } finally {
      uuid.mockRestore()
    }
  })

  it("restores adjacent custom blocks while preserving other child values", () => {
    const source = [
      { id: "paragraph-with-unknown-child", type: "p", children: [{ text: "Before" }, null, { text: " after" }] },
      { id: "toggle-a", type: "toggle", children: [{ type: "p", children: [{ text: "A" }] }] },
      { id: "toggle-b", type: "toggle", children: [{ type: "p", children: [{ text: "B" }] }] },
    ]
    const markdown = plateToMarkdown(source as any)
    const restored = markdownToPlateValue(markdown)
    expect(restored.filter((node) => node.type === "toggle")).toHaveLength(2)
    expect(restored.some((node) => JSON.stringify(node).includes("Before"))).toBe(true)
  })
})
