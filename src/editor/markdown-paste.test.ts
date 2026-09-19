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

function pasteEvent(text: string, options: { html?: string; markdown?: string; types?: string[] } = {}) {
  const preventDefault = vi.fn()
  const stopPropagation = vi.fn()
  return {
    preventDefault,
    stopPropagation,
    clipboardData: {
      files: [],
      items: [],
      types: options.types ?? ["text/plain"],
      getData: (type: string) => type === "text/plain"
        ? text
        : type === "text/markdown"
          ? options.markdown ?? ""
          : type === "text/html"
            ? options.html ?? ""
            : "",
    },
  } as unknown as React.ClipboardEvent<HTMLDivElement> & {
    preventDefault: ReturnType<typeof vi.fn>
    stopPropagation: ReturnType<typeof vi.fn>
  }
}

describe("handleMarkdownPaste", () => {
  it("keeps C source with angle-bracket includes and nested fences intact", async () => {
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
    const editor = makeEditor()
    const event = pasteEvent(source)

    await expect(handleMarkdownPaste(event, editor)).resolves.toBe(true)

    const inserted = editor.insertNodes.mock.calls[0]?.[0] as Array<any>
    const flattenText = (node: any): string => {
      if (!node || typeof node !== "object") return ""
      if (Array.isArray(node)) return node.map(flattenText).join("\n")
      if (typeof node.text === "string") return node.text
      return flattenText(node.children)
    }
    expect(flattenText(inserted)).toContain("#include <sys/wait.h>")
    expect(flattenText(inserted)).toContain("return 0;")
    expect(inserted.filter((node) => node.type === "code_block")).toHaveLength(2)
    expect(event.preventDefault).toHaveBeenCalledTimes(1)
  }, 10_000)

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
  }, 10_000)

  it("pastes source nodes literally and leaves rich HTML to the native path", async () => {
    const codeEditor = makeEditor("code_block")
    const codeEvent = pasteEvent("# Heading\n\n- one\n- two")
    await expect(handleMarkdownPaste(codeEvent, codeEditor)).resolves.toBe(true)
    expect(codeEvent.preventDefault).toHaveBeenCalledTimes(1)
    expect(codeEvent.stopPropagation).toHaveBeenCalledTimes(1)
    expect(codeEditor.insertText).toHaveBeenCalledWith(
      "# Heading\n\n- one\n- two",
      expect.objectContaining({ at: expect.anything() }),
    )

    const richEditor = makeEditor()
    const richEvent = pasteEvent("# Heading\n\n- one\n- two", { html: "<h1>Heading</h1>" })
    await expect(handleMarkdownPaste(richEvent, richEditor)).resolves.toBe(false)
    expect(richEvent.preventDefault).not.toHaveBeenCalled()
  })

  it("uses an explicit Markdown clipboard flavor when plain text is unavailable", async () => {
    const editor = makeEditor()
    const event = pasteEvent("", {
      markdown: "# From Markdown\n\n- one\n- two",
      types: ["text/markdown"],
    })

    await expect(handleMarkdownPaste(event, editor)).resolves.toBe(true)

    expect(editor.insertNodes).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ type: "h1" })]),
      expect.objectContaining({ select: true }),
    )
  })

  it("does not intercept Markdown-looking text pasted into a toolbar input", async () => {
    const editor = makeEditor()
    const input = document.createElement("input")
    const event = pasteEvent("# Heading\n\n- one")
    Object.defineProperty(event, "target", { value: input })

    await expect(handleMarkdownPaste(event, editor)).resolves.toBe(false)
    expect(event.preventDefault).not.toHaveBeenCalled()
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

  it("handles nested code blocks by detecting source context via editor.api.above", async () => {
    const editor = makeEditor("p")
    editor.api = {
      above: vi.fn().mockReturnValue([{ type: "code_line" }]),
      hasPath: vi.fn().mockReturnValue(true),
    } as any
    const event = pasteEvent("# Heading\n\n- one\n- two")
    await expect(handleMarkdownPaste(event, editor)).resolves.toBe(true)
    expect(event.preventDefault).toHaveBeenCalledTimes(1)
    expect(editor.insertText).toHaveBeenCalledWith(
      "# Heading\n\n- one\n- two",
      expect.objectContaining({ at: expect.anything() }),
    )
  })

  it("permits structured markdown with single-hyphen tables, single-line math, and underleaf tags", async () => {
    const { isClearlyStructuredMarkdown, hasUnsafeMarkdownPasteSyntax } = await import("./markdown-paste-heuristics")

    // Single-hyphen table
    expect(isClearlyStructuredMarkdown("| Col A | Col B |\n| - | - |\n| 1 | 2 |")).toBe(true)

    // Single-line display math
    expect(isClearlyStructuredMarkdown("Some text\n$$E = mc^2$$")).toBe(true)

    // Underleaf custom tags allowed in paste heuristics
    expect(isClearlyStructuredMarkdown("<underleaf-mermaid data-underleaf=\"abc\" />\n")).toBe(true)
    expect(hasUnsafeMarkdownPasteSyntax("<underleaf-mermaid data-underleaf=\"abc\" />")).toBe(false)
    expect(hasUnsafeMarkdownPasteSyntax("<underleaf-drawing data-underleaf=\"abc\" />")).toBe(false)

    // Normal English line starting with 'import' or 'export' is NOT unsafe MDX
    expect(hasUnsafeMarkdownPasteSyntax("import raw materials from overseas\nand produce goods.")).toBe(false)
    expect(hasUnsafeMarkdownPasteSyntax("export agricultural goods to europe\nevery summer.")).toBe(false)

    // Real MDX import/export is unsafe
    expect(hasUnsafeMarkdownPasteSyntax("import React from 'react'")).toBe(true)
    expect(hasUnsafeMarkdownPasteSyntax("export const foo = 1")).toBe(true)

    // Inline unsafe HTML script tag is detected
    expect(hasUnsafeMarkdownPasteSyntax("Text with inline <script>alert(1)</script> here")).toBe(true)
  })

  it("inserts unsafe multiline text literally instead of delegating to MDX recovery", async () => {
    const editor = makeEditor()
    const event = pasteEvent("<Widget value={broken\nsecond line")

    await expect(handleMarkdownPaste(event, editor)).resolves.toBe(true)

    expect(event.preventDefault).toHaveBeenCalledTimes(1)
    expect(editor.insertText).toHaveBeenCalledWith(
      "<Widget value={broken\nsecond line",
      expect.objectContaining({ at: expect.anything() }),
    )
    expect(editor.insertNodes).not.toHaveBeenCalled()
  })
})
