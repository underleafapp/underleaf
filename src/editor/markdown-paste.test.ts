import { describe, expect, it, vi } from "vitest"
import type { PlateEditor } from "platejs/react"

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

import { handleMarkdownPaste } from "./markdown-paste"

function makeEditor(type = "p") {
  const insertNodes = vi.fn()
  const insertText = vi.fn()
  return {
    children: [{ id: "existing", type, children: [{ text: "" }] }],
    selection: { anchor: { path: [0, 0], offset: 0 }, focus: { path: [0, 0], offset: 0 } },
    tf: {
      withoutNormalizing: (fn: () => void) => fn(),
      insertNodes,
      insertText,
    },
    insertNodes,
    insertText,
  } as unknown as PlateEditor & { insertNodes: ReturnType<typeof vi.fn>; insertText: ReturnType<typeof vi.fn> }
}

function pasteEvent(text: string, options: { html?: string; types?: string[] } = {}) {
  const preventDefault = vi.fn()
  const stopPropagation = vi.fn()
  return {
    preventDefault,
    stopPropagation,
    clipboardData: {
      files: [],
      items: [],
      types: options.types ?? ["text/plain"],
      getData: (type: string) => type === "text/plain" ? text : type === "text/html" ? options.html ?? "" : "",
    },
  } as unknown as React.ClipboardEvent<HTMLDivElement> & {
    preventDefault: ReturnType<typeof vi.fn>
    stopPropagation: ReturnType<typeof vi.fn>
  }
}

describe("handleMarkdownPaste", () => {
  it("intercepts and inserts a structured Markdown fragment", async () => {
    const editor = makeEditor()
    const event = pasteEvent("# Heading\n\n- one\n- two")

    await expect(handleMarkdownPaste(event, editor)).resolves.toBe(true)

    expect(event.preventDefault).toHaveBeenCalledTimes(1)
    expect(event.stopPropagation).toHaveBeenCalledTimes(1)
    expect(editor.insertNodes).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ type: "h1" })]),
      expect.objectContaining({ select: true }),
    )
  })

  it("leaves source nodes and rich HTML to the native paste path", async () => {
    const codeEditor = makeEditor("code_block")
    const codeEvent = pasteEvent("# Heading\n\n- one\n- two")
    await expect(handleMarkdownPaste(codeEvent, codeEditor)).resolves.toBe(false)
    expect(codeEvent.preventDefault).not.toHaveBeenCalled()

    const richEditor = makeEditor()
    const richEvent = pasteEvent("# Heading\n\n- one\n- two", { html: "<h1>Heading</h1>" })
    await expect(handleMarkdownPaste(richEvent, richEditor)).resolves.toBe(false)
    expect(richEvent.preventDefault).not.toHaveBeenCalled()
  })

  it("converts structured Markdown despite browser-added wrapper-only HTML", async () => {
    const editor = makeEditor()
    const markdown = "# Underleaf Performance Rewrite Plan\n\n## Summary\n\n- First finding\n- Second finding"
    const event = pasteEvent(markdown, {
      html: "<div># Underleaf Performance Rewrite Plan</div><div><br></div><div>## Summary</div><div><br></div><div>- First finding</div><div>- Second finding</div>",
    })

    await expect(handleMarkdownPaste(event, editor)).resolves.toBe(true)

    expect(event.preventDefault).toHaveBeenCalledTimes(1)
    expect(editor.insertNodes).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ type: "h1" }),
        expect.objectContaining({ type: "h2" }),
      ]),
      expect.objectContaining({ select: true }),
    )
  })
})
