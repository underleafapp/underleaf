import { createPlateEditor } from "platejs/react"
import { describe, expect, it } from "vitest"

import { ToggleKit } from "./toggle-kit"

const editor = createPlateEditor({ plugins: ToggleKit })
const aboveNodes = editor.getPlugin({ key: "toggle" }).render.aboveNodes as unknown as (props: unknown) => unknown
const wrapperFor = (children: unknown[]) => aboveNodes({ editor: { children } })

describe("ToggleKit", () => {
  it("adds no per-element wrapper to a document without toggles", () => {
    expect(wrapperFor([{ type: "p", children: [{ text: "Hello" }] }])).toBeUndefined()
  })

  it("still wraps elements when an old file holds a toggle, even a nested one", () => {
    expect(wrapperFor([{ type: "toggle", children: [{ text: "Old" }] }])).toBeTypeOf("function")
    expect(wrapperFor([{ type: "blockquote", children: [{ type: "toggle", children: [{ text: "Old" }] }] }])).toBeTypeOf("function")
  })
})
