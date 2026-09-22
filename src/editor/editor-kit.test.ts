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

import { EditorKit } from "./editor-kit"
import { setBlockType } from "@/components/editor/transforms"
import { BlockSelectionPlugin } from "@platejs/selection/react"
import { CodeBlockPlugin } from "@platejs/code-block/react"

describe("EditorKit", () => {
  const keys = EditorKit.map((plugin) =>
    typeof plugin === "object" && plugin !== null && "key" in plugin
      ? (plugin.key as string)
      : undefined,
  )

  it("is a non-empty array", () => {
    expect(Array.isArray(EditorKit)).toBe(true)
    expect(EditorKit.length).toBeGreaterThan(0)
  })

  it("contains no undefined/null plugin slots (bad imports surface here)", () => {
    for (const [index, plugin] of EditorKit.entries()) {
      expect(plugin, `slot ${index} must be defined`).toBeDefined()
      expect(plugin, `slot ${index} must not be null`).not.toBeNull()
    }
  })

  it("gives every plugin a truthy key", () => {
    for (const [index, key] of keys.entries()) {
      expect(key, `plugin at slot ${index} must declare a key`).toBeTruthy()
    }
  })

  it("includes core block elements", () => {
    expect(keys).toContain("p")
    expect(keys).toContain("h1")
    expect(keys).toContain("h2")
    expect(keys).toContain("h3")
    expect(keys).toContain("blockquote")
    expect(keys).toContain("hr")
  })

  it("includes rich-content blocks used by Underleaf documents", () => {
    expect(keys).toContain("code_block")
    expect(keys).toContain("code_line")
    expect(keys).toContain("table")
    expect(keys).toContain("callout")
    expect(keys).toContain("toc")
    expect(keys).toContain("equation")
    expect(keys).toContain("inline_equation")
  })

  it("includes marks and links", () => {
    expect(keys).toContain("bold")
    expect(keys).toContain("italic")
    expect(keys).toContain("underline")
    expect(keys).toContain("a")
  })

  it("includes editing-behavior plugins", () => {
    expect(keys).toContain("slash_command")
    expect(keys).toContain("blockSelection")
    expect(keys).toContain("autoformatShortcuts")
    expect(keys).toContain("dnd")
    expect(keys).toContain("history")
    expect(keys).toContain("trailingBlock")
  })

  it("includes the floating toolbar without a persistent toolbar", () => {
    expect(keys).not.toContain("fixed-toolbar")
    expect(keys).toContain("floating-toolbar")
  })

  it("includes the Underleaf block menu surface", () => {
    expect(keys).toContain("underleaf-block-menu")
  })

  it("registers block selection before selection-overriding element plugins", () => {
    const indexOf = (key: string) => keys.indexOf(key)
    expect(indexOf("blockSelection")).toBeGreaterThanOrEqual(0)
    expect(indexOf("blockSelection")).toBeLessThan(indexOf("table"))
    expect(indexOf("blockSelection")).toBeLessThan(indexOf("code_block"))
    expect(indexOf("blockSelection")).toBeLessThan(indexOf("column"))
    expect(indexOf("underleaf-block-menu")).toBeGreaterThan(indexOf("blockSelection"))
  })

  it("keeps visual Markdown blocks reversible", () => {
    const editor = createPlateEditor({ plugins: EditorKit })
    const plugin = (key: string) => editor.getPlugin({ key }) as any

    for (const key of ["h1", "h2", "h3", "h4", "h5", "h6"]) {
      expect(plugin(key).rules).toMatchObject({
        break: { splitReset: true },
        delete: { start: "reset" },
        merge: { removeEmpty: true },
      })
    }

    expect(plugin("code_block").rules).toMatchObject({
      delete: { empty: "reset" },
    })
    expect(editor.getOptions(CodeBlockPlugin).defaultLanguage).toBe("auto")
  })

  it("removes visual block formatting with Backspace at the block start", () => {
    for (const type of ["h1", "toggle"]) {
      const editor = createPlateEditor({
        plugins: EditorKit,
        value: [{ type, children: [{ text: "Editable" }] }],
      })
      editor.tf.select({
        anchor: { path: [0, 0], offset: 0 },
        focus: { path: [0, 0], offset: 0 },
      })

      editor.tf.deleteBackward("character")

      expect(editor.children).toMatchObject([
        { type: "p", children: [{ text: "Editable" }] },
      ])
    }
  })

  it.each([
    { marker: "***", expected: { type: "hr" } },
    { marker: "+", expected: { listStyleType: "disc" } },
    { marker: "[ ]", expected: { listStyleType: "todo", checked: false } },
  ])("applies the $marker Markdown input rule", ({ marker, expected }) => {
    const editor = createPlateEditor({
      plugins: EditorKit,
      value: [{ id: "initial", type: "p", children: [{ text: "" }] }],
    })
    editor.tf.select({ path: [0, 0], offset: 0 })

    editor.tf.insertText(marker)
    editor.tf.insertText(" ")

    expect(editor.children[0]).toMatchObject(expected)
  })

  it("applies turn-into actions to every selected block without replacing node data", () => {
    const editor = createPlateEditor({
      plugins: EditorKit,
      value: [
        { id: "first", type: "p", align: "center", children: [{ text: "First" }] },
        { id: "second", type: "p", listStyleType: "disc", children: [{ text: "Second" }] },
      ],
    })
    editor.getApi(BlockSelectionPlugin).blockSelection.set(["first", "second"])

    setBlockType(editor, KEYS.h1)

    expect(editor.children.slice(0, 2)).toMatchObject([
      { id: "first", type: KEYS.h1, align: "center", children: [{ text: "First" }] },
      { id: "second", type: KEYS.h1, children: [{ text: "Second" }] },
    ])
  })
})
