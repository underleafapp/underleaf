import { describe, expect, it, vi } from "vitest"
import { createPlateEditor } from "platejs/react"
import { KEYS } from "platejs"

// @platejs/math ships an ESM chunk whose top-level `import "katex/dist/katex.min.css"`
// cannot be loaded natively by Node while the package stays externalized under
// Vitest ("Unknown file extension .css"). Stubbing the two entry points keeps
// that chunk out of the test graph; nothing here exercises real math rendering.
vi.mock("@platejs/math", async () => {
  // Build the stubs with plate's own factories so they pass internal plugin
  // validation exactly like the real ones.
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

vi.mock("@platejs/math/react", async () => {
  const { createPlatePlugin } = await import("platejs/react")
  return {
    EquationPlugin: createPlatePlugin({ key: "equation" }),
    InlineEquationPlugin: createPlatePlugin({ key: "inline_equation" }),
    useEquationElement: () => undefined,
    useEquationInput: () => undefined,
  }
})

// Same class of problem as @platejs/math above: react-tweet's theme files
// import CSS modules at the top level.
vi.mock("react-tweet", () => ({
  Tweet: () => null,
  EmbeddedTweet: () => null,
}))

import { underleafEditorOptions } from "./create-editor"

const type = (editor: ReturnType<typeof make>, text: string) => { for (const ch of text) editor.tf.insertText(ch) }
const make = (value: unknown[] = [{ id: "a", type: "p", children: [{ text: "" }] }]) => {
  const editor = createPlateEditor({ ...underleafEditorOptions(), value } as never)
  editor.tf.select(editor.api.end([0])!)
  return editor
}
const blocks = (editor: ReturnType<typeof make>) =>
  editor.children.map((node, index) => ({ type: node.type, listStyleType: node.listStyleType, indent: node.indent, text: editor.api.string([index]) }))

describe("editor input rules", () => {
  it("`1. ` in a bullet item numbers only that item", () => {
    const editor = make()
    type(editor, "- a"); editor.tf.insertBreak(); type(editor, "b"); editor.tf.insertBreak(); type(editor, "1. c")
    expect(blocks(editor).map((block) => block.listStyleType)).toEqual(["disc", "disc", "decimal"])
  })

  it("`> ` in a list item quotes it and leaves the list", () => {
    const editor = make([{ id: "a", type: "p", indent: 1, listStyleType: "decimal", children: [{ text: "" }] }])
    type(editor, "> quoted")
    const quote = editor.children[0]
    expect(quote.type).toBe("blockquote")
    expect(quote.listStyleType).toBeUndefined()
    expect((quote.children[0] as { listStyleType?: string; indent?: number }).listStyleType).toBeUndefined()
    expect((quote.children[0] as { indent?: number }).indent).toBeUndefined()
  })

  it("`---` makes an empty rule at the top level, with a paragraph after it", () => {
    const editor = make()
    type(editor, "---x")
    expect(blocks(editor).slice(0, 2)).toMatchObject([{ type: "hr", text: "" }, { type: "p", text: "x" }])
  })

  it("`---` inside a quote stays text", () => {
    const editor = make([{ id: "q", type: "blockquote", children: [{ id: "p", type: "p", children: [{ text: "" }] }] }])
    type(editor, "---")
    expect(blocks(editor).some((block) => block.type === "hr")).toBe(false)
    expect(editor.api.string([0])).toBe("---")
  })

  it("Enter on a second blank line leaves a code block", () => {
    const editor = make([{ id: "c", type: "code_block", children: [{ type: "code_line", children: [{ text: "x" }] }] }])
    editor.tf.insertBreak(); editor.tf.insertBreak(); editor.tf.insertBreak(); type(editor, "after")
    expect(blocks(editor).slice(0, 2)).toMatchObject([{ type: "code_block", text: "x" }, { type: "p", text: "after" }])
    expect(editor.children[0].children).toHaveLength(1)
  })

  it("Enter on an empty last paragraph leaves a theorem", () => {
    const editor = make([{ id: "t", type: "theorem", kind: "theorem", children: [{ id: "p", type: "p", children: [{ text: "body" }] }] }])
    editor.tf.insertBreak(); editor.tf.insertBreak(); type(editor, "after")
    expect(blocks(editor).slice(0, 2)).toMatchObject([{ type: "theorem", text: "body" }, { type: "p", text: "after" }])
  })
})
