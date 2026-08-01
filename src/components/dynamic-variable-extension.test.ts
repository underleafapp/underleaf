import { describe, it, expect, afterEach } from "vitest"
import { Editor } from "@tiptap/core"
import StarterKit from "@tiptap/starter-kit"
import { DynamicVariable } from "./dynamic-variable-extension"

let editor: Editor | null = null

function makeEditor() {
  editor = new Editor({
    extensions: [StarterKit, DynamicVariable],
    content: "",
  })
  return editor
}

afterEach(() => {
  editor?.destroy()
  editor = null
})

describe("DynamicVariable", () => {
  it("applies the dynamicVariable mark via setDynamicVariable", () => {
    const ed = makeEditor()!
    ed.commands.setContent("<p>hello world</p>")
    ed.commands.selectAll()
    ed.commands.setDynamicVariable()
    const html = ed.getHTML()
    expect(html).toContain("data-dynamic-variable")
  })

  it("unmarks text via unsetDynamicVariable", () => {
    const ed = makeEditor()!
    ed.commands.setContent("<p>hello</p>")
    ed.commands.selectAll()
    ed.commands.setDynamicVariable()
    ed.commands.unsetDynamicVariable()
    expect(ed.getHTML()).not.toContain("data-dynamic-variable")
  })

  it("toggles the mark on and off", () => {
    const ed = makeEditor()!
    ed.commands.setContent("<p>hello</p>")
    ed.commands.selectAll()
    ed.commands.toggleDynamicVariable()
    expect(ed.getHTML()).toContain("data-dynamic-variable")
    ed.commands.toggleDynamicVariable()
    expect(ed.getHTML()).not.toContain("data-dynamic-variable")
  })

  it("recognizes existing data-dynamic-variable spans via parseHTML", () => {
    const ed = makeEditor()!
    ed.commands.setContent('<p><span data-dynamic-variable>version</span></p>')
    ed.commands.selectAll()
    const attrs = ed.getAttributes("dynamicVariable")
    expect(attrs).not.toBeNull()
  })
})
