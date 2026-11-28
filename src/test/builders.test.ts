import { describe, expect, it } from "vitest"
import { createTestDocument, createTestEditor } from "./builders"

describe("typed document test builders", () => {
  it("creates a valid V2 document fixture", () => {
    const document = createTestDocument({ title: "Fixture" })

    expect(document.version).toBe(2)
    expect(document.title).toBe("Fixture")
    expect(document.content[0]?.id).toBe("paragraph-test")
  })

  it("creates a real typed Plate editor", () => {
    const editor = createTestEditor()

    expect(editor.children).toHaveLength(1)
    expect(editor.children[0]).toMatchObject({ type: "p" })
  })
})
