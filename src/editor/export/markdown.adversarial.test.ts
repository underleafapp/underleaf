import { describe, expect, it, vi } from "vitest"
import type { PlateEditor } from "platejs/react"
import { createPlateEditor } from "platejs/react"

vi.mock("@platejs/math", async () => {
  const { createSlatePlugin } = await import("@platejs/core")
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

import { handleMarkdownPaste } from "../markdown-paste"
import { hasUnsafeMarkdownPasteSyntax, isClearlyStructuredMarkdown, normalizePastedMathArtifacts } from "@underleaf/document-export/markdown-paste-heuristics"
import { markdownPasteToPlateValue, markdownToPlateValue } from "./markdown"
import { htmlToPlateValue } from "./html"

function flattenText(value: unknown): string {
  if (!value || typeof value !== "object") return ""
  if (Array.isArray(value)) return value.map(flattenText).join("\n")
  const node = value as { text?: unknown; texExpression?: unknown; children?: unknown }
  if (typeof node.text === "string") return node.text
  if (typeof node.texExpression === "string") return node.texExpression
  return flattenText(node.children)
}

const noTruncationCases = [
  {
    name: "C includes and operators",
    markdown: [
      "#include <stdio.h>",
      "#include <sys/wait.h>",
      "int main() {",
      "  if (left < right && right > zero) return 0;",
      "}",
      "KEEP_C_END",
    ].join("\n"),
    marker: "KEEP_C_END",
  },
  {
    name: "fenced C and C++ blocks",
    markdown: [
      "before",
      "",
      "```c",
      "#include <unistd.h>",
      "printf(\"hello <kiddo>\");",
      "```",
      "",
      "```cpp",
      "template <typename T>",
      "T value;",
      "```",
      "",
      "KEEP_FENCES_END",
    ].join("\n"),
    marker: "KEEP_FENCES_END",
  },
  {
    name: "unclosed fenced source",
    markdown: [
      "```rust",
      "fn main() {",
      "  let value: Vec<Option<String>> = vec![];",
      "}",
      "KEEP_UNCLOSED_FENCE_END",
    ].join("\n"),
    marker: "KEEP_UNCLOSED_FENCE_END",
  },
  {
    name: "four-backtick fence containing three backticks",
    markdown: [
      "````text",
      "a literal ``` marker",
      "KEEP_FOUR_FENCE_END",
      "````",
    ].join("\n"),
    marker: "KEEP_FOUR_FENCE_END",
  },
  {
    name: "tilde fence",
    markdown: [
      "~~~python",
      "print(f\"value <{name}>\")",
      "KEEP_TILDE_END",
      "~~~",
    ].join("\n"),
    marker: "KEEP_TILDE_END",
  },
  {
    name: "malformed JSX-like text",
    markdown: [
      "The source starts here:",
      "<Widget value={broken",
      "still source text",
      "KEEP_MALFORMED_MDX_END",
    ].join("\n"),
    marker: "KEEP_MALFORMED_MDX_END",
  },
  {
    name: "shell substitutions and redirection",
    markdown: [
      "echo \"$(printf '<tag>')\" > output.txt",
      "cat <<EOF",
      "literal $HOME",
      "EOF",
      "KEEP_SHELL_END",
    ].join("\n"),
    marker: "KEEP_SHELL_END",
  },
  {
    name: "SQL comparisons and quoted angle text",
    markdown: [
      "SELECT * FROM users",
      "WHERE id < 10 AND name <> '<anonymous>';",
      "KEEP_SQL_END",
    ].join("\n"),
    marker: "KEEP_SQL_END",
  },
  {
    name: "CRLF and CR line endings",
    markdown: "# Heading\r\n\r\nline one\rline two\r\nKEEP_LINE_END",
    marker: "KEEP_LINE_END",
  },
  {
    name: "unicode and bidirectional text",
    markdown: "## 日本語 👩‍💻\n\nمرحبا بالعالم — שלום\n\nKEEP_UNICODE_END",
    marker: "KEEP_UNICODE_END",
  },
  {
    name: "escaped punctuation and entities",
    markdown: "literal &lt;tag&gt; and \\*not emphasis\\*\n\nKEEP_ESCAPES_END",
    marker: "KEEP_ESCAPES_END",
  },
  {
    name: "nested list and quote",
    markdown: [
      "> quoted",
      ">",
      "> - nested one",
      ">   - nested two",
      "",
      "1. first",
      "   1. second",
      "",
      "KEEP_NESTED_END",
    ].join("\n"),
    marker: "KEEP_NESTED_END",
  },
  {
    name: "table with pipes and escaped cells",
    markdown: [
      "| Name | Value |",
      "| --- | --- |",
      "| `a|b` | **x** \\| y |",
      "",
      "KEEP_TABLE_END",
    ].join("\n"),
    marker: "KEEP_TABLE_END",
  },
  {
    name: "unclosed display math",
    markdown: [
      "$$",
      "x < y + z",
      "KEEP_MATH_END",
    ].join("\n"),
    marker: "KEEP_MATH_END",
  },
  {
    name: "control characters and zero-width text",
    markdown: "prefix\u0000\u0001\u200B\tvalue\n\nKEEP_CONTROL_END",
    marker: "KEEP_CONTROL_END",
  },
  {
    name: "Unicode line separator and trailing backslash",
    markdown: "line one\u2028line two\\\nline three\nKEEP_SEPARATOR_END",
    marker: "KEEP_SEPARATOR_END",
  },
  {
    name: "autolink with punctuation",
    markdown: "<https://example.com/a.b?q=1>\n\nKEEP_AUTOLINK_END",
    marker: "KEEP_AUTOLINK_END",
  },
] as const

describe("Markdown codec adversarial inputs", () => {
  it("does not tokenize custom tags inside fenced source while repairing duplicated fractions outside", () => {
    const fenced = "```tsx\nconst preview = <underleaf-mermaid />\n```"
    expect(normalizePastedMathArtifacts(fenced)).toBe(fenced)
    expect(normalizePastedMathArtifacts("10/11\\frac{10}{11}")).toBe("$\\frac{10}{11}$")
  })

  it.each(noTruncationCases)("does not truncate $name", ({ markdown, marker }) => {
    const value = markdownToPlateValue(markdown)
    expect(flattenText(value)).toContain(marker)
  })

  it("keeps valid structured fragments parseable across common Markdown extensions", () => {
    const cases = [
      "# heading\n\nparagraph\n\n- one\n- two",
      "# heading\n\n#include <sys/wait.h>\nKEEP_STRUCTURED_SOURCE_END",
      "> quote\n\n1. first\n2. second",
      "| a | b |\n| --- | --- |\n| 1 | 2 |",
      "$$\nx + y\n$$",
      "```ts\nconst value = <Widget />\n```",
      "````text\nliteral ``` marker\n````",
      "<underleaf-mermaid data-underleaf=\"abc\" />\n",
    ]

    for (const markdown of cases) {
      expect(isClearlyStructuredMarkdown(markdown), markdown).toBe(true)
      expect(hasUnsafeMarkdownPasteSyntax(markdown), markdown).toBe(false)
      const value = markdownPasteToPlateValue(markdown, [])
      expect(value, markdown).not.toBeNull()
      expect(value?.every((node) => typeof (node as { id?: unknown }).id === "string"), markdown).toBe(true)
      if (markdown.includes("KEEP_STRUCTURED_SOURCE_END")) {
        expect(flattenText(value), markdown).toContain("KEEP_STRUCTURED_SOURCE_END")
        expect(flattenText(value), markdown).toContain("#include <sys/wait.h>")
      }
    }
  })

  it("rejects executable, raw HTML, and unknown JSX-like clipboard content", () => {
    const cases = [
      "import React from 'react'\n\n# keep this",
      "export const answer = 42\n\n# keep this",
      "<script>alert(1)</script>\n\n# keep this",
      "<Widget value={answer} />\n\n# keep this",
      "<div>raw HTML</div>\n\n# keep this",
      "<Widget value={broken\n# keep this",
      "<div\n# keep this",
      "{danger}\n\n# keep this",
      "Text {/* comment */}\n\n# keep this",
      "{broken\n# keep this",
    ]

    for (const markdown of cases) {
      expect(hasUnsafeMarkdownPasteSyntax(markdown), markdown).toBe(true)
      expect(markdownPasteToPlateValue(markdown, []), markdown).toBeNull()
    }
  })

  it("does not drop MDX expressions during direct codec deserialization", () => {
    for (const markdown of [
      "Text {danger}\n\nKEEP_EXPRESSION_END",
      "Text {/* comment */}\n\nKEEP_COMMENT_END",
      "Text {broken\nKEEP_UNCLOSED_EXPRESSION_END",
    ]) {
      expect(flattenText(markdownToPlateValue(markdown)), markdown).toContain(markdown.split("\n").at(-1))
    }
  })

  it("does not truncate source text when semantic HTML is the clipboard flavor", () => {
    const cases = [
      {
        html: "<pre><code>#include &lt;sys/wait.h&gt;\nif (a &lt; b) {\nKEEP_HTML_C_END\n}</code></pre>",
        marker: "KEEP_HTML_C_END",
      },
      {
        html: "<div><p>first &amp; second</p><p><span>KEEP_HTML_WRAPPER_END</span></p></div>",
        marker: "KEEP_HTML_WRAPPER_END",
      },
      {
        html: "<table><tbody><tr><th>key</th><th>value</th></tr><tr><td>x</td><td>KEEP_HTML_TABLE_END</td></tr></tbody></table>",
        marker: "KEEP_HTML_TABLE_END",
      },
    ]

    for (const { html, marker } of cases) {
      const text = flattenText(htmlToPlateValue(html))
      expect(text, html).toContain(marker)
    }
  })
})

function makeEditor(type = "p") {
  const insertNodes = vi.fn()
  const insertText = vi.fn()
  const insertFragment = vi.fn()
  return {
    children: [{ id: "existing", type, children: [{ text: "" }] }],
    selection: { anchor: { path: [0, 0], offset: 0 }, focus: { path: [0, 0], offset: 0 } },
    tf: {
      withoutNormalizing: (fn: () => void) => fn(),
      insertNodes,
      insertText,
      insertFragment,
    },
    insertNodes,
    insertText,
    insertFragment,
  } as unknown as PlateEditor & {
    insertNodes: ReturnType<typeof vi.fn>
    insertText: ReturnType<typeof vi.fn>
    insertFragment: ReturnType<typeof vi.fn>
  }
}

function pasteEvent(
  text: string,
  options: { html?: string; markdown?: string; types?: string[]; items?: Array<{ kind: string }> } = {},
) {
  const preventDefault = vi.fn()
  const stopPropagation = vi.fn()
  return {
    preventDefault,
    stopPropagation,
    clipboardData: {
      files: [],
      items: options.items ?? [],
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

describe("Markdown paste adversarial inputs", () => {
  it("inserts arbitrary multiline source literally", async () => {
    const source = "#include <sys/wait.h>\r\n\nif (a < b) {\r\n  KEEP_LITERAL_END\r\n}"
    const editor = makeEditor()
    const event = pasteEvent(source)

    await expect(handleMarkdownPaste(event, editor)).resolves.toBe(true)

    expect(editor.insertFragment).toHaveBeenCalledWith(
      [
        { id: expect.any(String), type: "p", children: [{ text: "#include <sys/wait.h>" }] },
        { id: expect.any(String), type: "p", children: [{ text: "" }] },
        { id: expect.any(String), type: "p", children: [{ text: "if (a < b) {" }] },
        { id: expect.any(String), type: "p", children: [{ text: "  KEEP_LITERAL_END" }] },
        { id: expect.any(String), type: "p", children: [{ text: "}" }] },
      ],
      expect.objectContaining({ at: expect.anything() }),
    )
    expect(event.preventDefault).toHaveBeenCalledTimes(1)
    expect(event.stopPropagation).toHaveBeenCalledTimes(1)
  })

  it("does not delegate one-line angle-bracket source to MDX recovery", async () => {
    const editor = makeEditor()
    const event = pasteEvent("#include <stdio.h>")

    await expect(handleMarkdownPaste(event, editor)).resolves.toBe(true)

    expect(editor.insertText).toHaveBeenCalledWith(
      "#include <stdio.h>",
      expect.objectContaining({ at: expect.anything() }),
    )
    expect(editor.insertNodes).not.toHaveBeenCalled()
  })

  it("treats legacy CR-only multiline clipboard text as multiline", async () => {
    const editor = makeEditor()
    const event = pasteEvent("first line\rKEEP_CR_ONLY_END")

    await expect(handleMarkdownPaste(event, editor)).resolves.toBe(true)

    expect(editor.insertFragment).toHaveBeenCalledWith(
      [
        { id: expect.any(String), type: "p", children: [{ text: "first line" }] },
        { id: expect.any(String), type: "p", children: [{ text: "KEEP_CR_ONLY_END" }] },
      ],
      expect.objectContaining({ at: expect.anything() }),
    )
  })

  it("keeps multiline source paste inside a real code block", async () => {
    const editor = createPlateEditor({
      value: [{
        id: "code-block",
        type: "code_block",
        lang: "c",
        children: [{ id: "code-line", type: "code_line", children: [{ text: "" }] }],
      }],
    })
    editor.tf.select({
      anchor: { path: [0, 0, 0], offset: 0 },
      focus: { path: [0, 0, 0], offset: 0 },
    })
    const event = pasteEvent("#include <stdio.h>\nKEEP_CODE_BLOCK_END")

    await expect(handleMarkdownPaste(event, editor)).resolves.toBe(true)

    expect(flattenText(editor.children)).toContain("#include <stdio.h>")
    expect(flattenText(editor.children)).toContain("KEEP_CODE_BLOCK_END")
    expect(editor.children.every((node) => node.type === "code_block")).toBe(true)
    const codeLines = (editor.children[0] as any).children
    expect(codeLines.every((node: any) => node.type === "code_line")).toBe(true)
    expect(new Set(codeLines.map((node: any) => node.id)).size).toBe(codeLines.length)
  })

  it("does not hijack a toolbar input while the editor selection is in source", async () => {
    const editor = makeEditor("code_block")
    const input = document.createElement("input")
    const event = pasteEvent("#include <stdio.h>")
    Object.defineProperty(event, "target", { value: input })

    await expect(handleMarkdownPaste(event, editor)).resolves.toBe(false)
    expect(event.preventDefault).not.toHaveBeenCalled()
    expect(editor.insertText).not.toHaveBeenCalled()
  })

  it("recognizes parameterized Markdown clipboard MIME types", async () => {
    const editor = makeEditor()
    const event = pasteEvent("plain fallback", {
      markdown: "# From parameterized Markdown\n\n- one",
      types: ["text/plain", "text/markdown; charset=utf-8"],
    })

    await expect(handleMarkdownPaste(event, editor)).resolves.toBe(true)
    expect(editor.insertFragment).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ type: "h1" })]),
      expect.objectContaining({ at: expect.anything() }),
    )
  })

  it("leaves semantically rich HTML, files, and native fragments to Plate", async () => {
    for (const { text, options } of [
      { text: "const x = 1", options: { html: "<pre><code>const x = 1</code></pre>" } },
      { text: "# heading\n\n- one", options: { items: [{ kind: "file" }] } },
      { text: "# heading\n\n- one", options: { types: ["text/plain", "application/x-slate-fragment"] } },
    ]) {
      const editor = makeEditor()
      const event = pasteEvent(text, options)
      await expect(handleMarkdownPaste(event, editor)).resolves.toBe(false)
      expect(event.preventDefault).not.toHaveBeenCalled()
    }
  })

  it("prefers faithful plain text when rich code HTML contains unescaped source tags", async () => {
    const source = "#include <sys/wait.h>\nKEEP_RAW_HTML_CODE_END"
    const editor = makeEditor()
    const event = pasteEvent(source, {
      html: "<pre><code>" + source + "</code></pre>",
    })

    await expect(handleMarkdownPaste(event, editor)).resolves.toBe(true)

    expect(editor.insertFragment).toHaveBeenCalledWith(
      [
        { id: expect.any(String), type: "p", children: [{ text: "#include <sys/wait.h>" }] },
        { id: expect.any(String), type: "p", children: [{ text: "KEEP_RAW_HTML_CODE_END" }] },
      ],
      expect.objectContaining({ at: expect.anything() }),
    )
  })

  it("does not throw when the selection API rejects a malformed runtime selection", async () => {
    const editor = makeEditor()
    editor.api = {
      above: vi.fn(() => {
        throw new Error("stale selection")
      }),
    } as any
    editor.selection = { anchor: { path: undefined, offset: 0 }, focus: { path: undefined, offset: 0 } } as any
    const event = pasteEvent("# heading\n\n- one")

    await expect(handleMarkdownPaste(event, editor)).resolves.toBe(true)
    expect(editor.insertNodes).toHaveBeenCalled()
  })

  it("does not throw when a stale editor exposes no selection anchors", async () => {
    const editor = makeEditor()
    editor.selection = {} as any
    const event = pasteEvent("# heading\n\n- one")

    await expect(handleMarkdownPaste(event, editor)).resolves.toBe(true)
    expect(editor.insertNodes).toHaveBeenCalledWith(expect.any(Array), { select: true })
  })

  it("lets native paste proceed when clipboard data access fails", async () => {
    const editor = makeEditor()
    const event = pasteEvent("# heading\n\n- one")
    ;(event.clipboardData as any).getData = vi.fn(() => {
      throw new Error("clipboard permission revoked")
    })

    await expect(handleMarkdownPaste(event, editor)).resolves.toBe(false)
    expect(event.preventDefault).not.toHaveBeenCalled()
  })

  it("falls back to text insertion when fragment insertion is rejected", async () => {
    const editor = makeEditor()
    editor.tf.insertFragment = vi.fn(() => {
      throw new Error("fragment shape rejected")
    })
    const event = pasteEvent("first line\nKEEP_FRAGMENT_FALLBACK_END")

    await expect(handleMarkdownPaste(event, editor)).resolves.toBe(true)
    expect(editor.insertText).toHaveBeenCalledWith(
      "first line\nKEEP_FRAGMENT_FALLBACK_END",
      expect.objectContaining({ at: expect.anything() }),
    )
  })

  it("uses the original selection if async paste insertion later falls back to literal text", async () => {
    const editor = makeEditor()
    const originalSelection = structuredClone(editor.selection)
    editor.tf.insertNodes = vi.fn(() => {
      throw new Error("simulated plugin rejection")
    })
    const event = pasteEvent("# heading\n\n- one")
    const pending = handleMarkdownPaste(event, editor, "draft-id")

    editor.selection = {
      anchor: { path: [0, 0], offset: 99 },
      focus: { path: [0, 0], offset: 99 },
    } as any
    await expect(pending).resolves.toBe(true)

    expect(editor.insertFragment).toHaveBeenCalledWith(
      expect.any(Array),
      expect.objectContaining({ at: originalSelection }),
    )
  }, 10_000)
})
