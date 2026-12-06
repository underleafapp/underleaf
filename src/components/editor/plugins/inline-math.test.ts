import { describe, expect, it, vi } from "vitest"
import { createPlateEditor } from "platejs/react"

vi.mock("react-tweet", () => ({ Tweet: () => null, EmbeddedTweet: () => null }))

import { underleafEditorOptions } from "@/editor/create-editor"
import { endsInsideMath } from "./autoformat-kit"

const make = () => {
  const editor = createPlateEditor({ ...underleafEditorOptions(), value: [{ id: "a", type: "p", children: [{ text: "" }] }] } as never)
  editor.tf.select(editor.api.end([0])!)
  return editor
}
const type = (editor: ReturnType<typeof make>, text: string) => { for (const ch of text) editor.tf.insertText(ch) }
const inlines = (editor: ReturnType<typeof make>) => (editor.children[0] as { children: { type?: string; texExpression?: string; text?: string }[] }).children

describe("endsInsideMath", () => {
  it("tracks inline and display spans", () => {
    expect(endsInsideMath("Before $E=mc")).toBe(true)
    expect(endsInsideMath("Before $E$ after")).toBe(false)
    expect(endsInsideMath("$$a")).toBe(true)
    expect(endsInsideMath("$$a$$ then 2^")).toBe(false)
    expect(endsInsideMath("costs \\$5 and 2")).toBe(false)
  })
})

describe("typing math", () => {
  it("keeps ^2 as TeX inside $…$ and lets prose continue after the closing $", () => {
    const editor = make()
    type(editor, "Before $E=mc^2$ after.")
    const nodes = inlines(editor)
    const equation = nodes.find((node) => node.type === "inline_equation")
    expect(equation?.texExpression).toBe("E=mc^2")
    expect(nodes.map((node) => node.text ?? "").join("")).toBe("Before  after.")
    expect(editor.api.above({ match: { type: "inline_equation" } })).toBeUndefined()
  })

  it("still turns ^2 into a superscript outside math", () => {
    const editor = make()
    type(editor, "x^2")
    expect(editor.api.string([0])).toBe("x²")
  })

  it("types a display equation without rewriting its TeX", () => {
    const editor = make()
    type(editor, "$$")
    type(editor, "a^2 + b^2")
    expect(editor.children.some((node) => node.type === "equation")).toBe(true)
    expect(JSON.stringify(editor.children)).not.toContain("²")
  })
})
