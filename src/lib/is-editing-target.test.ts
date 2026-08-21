import { describe, expect, it } from "vitest"
import { isEditingTarget } from "./is-editing-target"

describe("isEditingTarget", () => {
  it("treats form text controls as editing targets", () => {
    expect(isEditingTarget(document.createElement("input"))).toBe(true)
    expect(isEditingTarget(document.createElement("textarea"))).toBe(true)
  })

  it("treats contenteditable elements and their descendants as editing targets", () => {
    const editor = document.createElement("div")
    editor.contentEditable = "true"
    const child = document.createElement("span")
    editor.appendChild(child)
    document.body.appendChild(editor)

    expect(isEditingTarget(editor)).toBe(true)
    expect(isEditingTarget(child)).toBe(true)

    editor.remove()
  })

  it("rejects ordinary elements, non-elements, and null", () => {
    expect(isEditingTarget(document.createElement("button"))).toBe(false)
    expect(isEditingTarget(document)).toBe(false)
    expect(isEditingTarget(null)).toBe(false)
  })
})
