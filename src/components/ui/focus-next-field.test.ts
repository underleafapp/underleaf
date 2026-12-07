import { describe, expect, it } from "vitest"
import { focusNextField } from "./edit-in-place"

describe("Enter in an in-place field", () => {
  it("moves to the next field of the block, and finishes on the last one", () => {
    document.body.innerHTML = '<div contenteditable="false"><span id="a" data-edit-field contenteditable="plaintext-only">A</span><span id="b" data-edit-field contenteditable="plaintext-only">B</span></div><span id="c" data-edit-field contenteditable="plaintext-only">C</span>'
    const [a, b, c] = ["a", "b", "c"].map((id) => document.getElementById(id)!)
    focusNextField(a!)
    expect(document.activeElement).toBe(b)
    focusNextField(b!)
    expect(document.activeElement).not.toBe(c)
  })
})
