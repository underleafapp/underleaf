import { beforeAll, describe, expect, it, vi } from "vitest"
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

import * as codec from "./markdown-paste"
import { captureMarkdownPaste } from "./markdown-paste-capture"

function handleMarkdownPaste(event: React.ClipboardEvent<HTMLDivElement>, editor: PlateEditor, draftId?: string, { claimPlainText = false } = {}) {
  return captureMarkdownPaste(event, editor, draftId, { codec, claimPlainText })
}

// Measure clipboard behavior after Vitest transforms the optional codec graph;
// cold module transformation is substantially slower than browser chunk loading.
// The Rust parser (src/generated/underleaf.wasm, `bun run build:wasm`) loads once.
beforeAll(async () => { await (await import('@/lib/markdown-parse')).parseMarkdown({ markdown: '# warm' }) }, 30000)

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
  it("keeps plain URL paste available to native link wrapping", async () => {
    const editor = makeEditor()
    expect(await handleMarkdownPaste(pasteEvent('https://example.com'), editor, undefined, { claimPlainText: true })).toBe(false)
    expect(editor.insertNodes).not.toHaveBeenCalled()
    const code = makeEditor('code_block')
    expect(await handleMarkdownPaste(pasteEvent('https://example.com'), code, undefined, { claimPlainText: true })).toBe(true)
    expect(code.insertText).toHaveBeenCalled()
  })
  it("keeps ambiguous multiline prose literal through the lazy clipboard owner", async () => {
    const editor = makeEditor()
    await handleMarkdownPaste(pasteEvent('one\ntwo'), editor, undefined, { claimPlainText: true })
    expect(editor.insertText).toHaveBeenCalledWith('one\ntwo', expect.anything())
    expect(editor.insertNodes).not.toHaveBeenCalled()
  })
  it("keeps single-line inline Markdown formatting through the lazy clipboard owner", async () => {
    const editor = makeEditor()
    await handleMarkdownPaste(pasteEvent('**bold** and `code`'), editor, undefined, { claimPlainText: true })
    expect(editor.insertNodes.mock.calls[0][0][0].children).toEqual([
      { text: 'bold', bold: true }, { text: ' and ' }, { text: 'code', code: true },
    ])
  }, 20000)

  it("tolerates a stale inline-code query during clipboard dispatch", async () => {
    const editor = makeEditor()
    Object.assign(editor, { api: { some: () => { throw new Error('stale selection') } } })
    await expect(handleMarkdownPaste(pasteEvent('one\ntwo'), editor)).resolves.toBe(true)
    expect(editor.insertText).toHaveBeenCalled()
  })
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

  it("puts pasted front matter in the document's title block", async () => {
    const { useDocumentStore, resetDocumentStore } = await import("./document/store")
    resetDocumentStore()
    const editor = makeEditor()
    const event = pasteEvent("---\ntitle: Pasted paper\nauthor: Ada Lovelace\n---\n\n# Intro\n\n- one\n- two")

    await expect(handleMarkdownPaste(event, editor)).resolves.toBe(true)

    expect(useDocumentStore.getState().publishing.frontMatter).toMatchObject({ title: "Pasted paper" })
    expect(editor.insertNodes).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ type: "h1" })]), expect.anything())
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

  it("claims ChatGPT-style KaTeX HTML and avoids inserting duplicate annotation text", async () => {
    const editor = makeEditor()
    const html = `<h2>CNF rules</h2>
      <p>Valid <span class="katex"><span class="katex-mathml"><math><semantics><annotation encoding="application/x-tex">\\boxed{A\\to BC}</annotation></semantics></math></span><span class="katex-html">A→BC</span></span></p>`
    const event = pasteEvent("A→BC\\boxed{A\\to BC}", {
      html,
      types: ["text/plain", "text/html"],
    })

    await expect(handleMarkdownPaste(event, editor)).resolves.toBe(true)

    const inserted = editor.insertNodes.mock.calls[0]?.[0] as Array<any>
    expect(inserted).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "h2" }),
    ]))
    const paragraph = inserted.find((node) => node.type === "p")
    expect(paragraph.children).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "inline_equation", texExpression: "\\boxed{A\\to BC}" }),
    ]))
    expect(JSON.stringify(inserted)).not.toContain("A→BC")
    expect(event.preventDefault).toHaveBeenCalledTimes(1)
    expect(event.stopPropagation).toHaveBeenCalledTimes(1)
  })

  it("preserves visible HTML text when a math annotation is malformed", async () => {
    const editor = makeEditor()
    const event = pasteEvent("", {
      html: `<p><span class="katex"><math><span>A→BC</span></math></span></p>`,
      types: ["text/html"],
    })

    await expect(handleMarkdownPaste(event, editor)).resolves.toBe(true)
    expect(editor.insertText).toHaveBeenCalledWith("A→BC", expect.objectContaining({ at: expect.anything() }))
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
    const { isClearlyStructuredMarkdown, hasUnsafeMarkdownPasteSyntax, normalizePastedMathArtifacts } = await import("@underleaf/document-export/markdown-paste-heuristics")

    // Single-hyphen table
    expect(isClearlyStructuredMarkdown("| Col A | Col B |\n| - | - |\n| 1 | 2 |")).toBe(true)

    // Single-line display math
    expect(isClearlyStructuredMarkdown("Some text\n$$E = mc^2$$")).toBe(true)

    // Underleaf custom tags allowed in paste heuristics
    expect(isClearlyStructuredMarkdown("<underleaf-mermaid data-underleaf=\"abc\" />\n")).toBe(true)
    expect(hasUnsafeMarkdownPasteSyntax("<underleaf-mermaid data-underleaf=\"abc\" />")).toBe(false)
    expect(hasUnsafeMarkdownPasteSyntax("<underleaf-drawing data-underleaf=\"abc\" />")).toBe(false)
    // The editor once kept its own copy of this allowlist, which lacked plots.
    expect(hasUnsafeMarkdownPasteSyntax("<underleaf-plot data-underleaf=\"abc\" />")).toBe(false)

    // Normal English line starting with 'import' or 'export' is NOT unsafe MDX
    expect(hasUnsafeMarkdownPasteSyntax("import raw materials from overseas\nand produce goods.")).toBe(false)
    expect(hasUnsafeMarkdownPasteSyntax("export agricultural goods to europe\nevery summer.")).toBe(false)

    // Real MDX import/export is unsafe
    expect(hasUnsafeMarkdownPasteSyntax("import React from 'react'")).toBe(true)
    expect(hasUnsafeMarkdownPasteSyntax("export const foo = 1")).toBe(true)

    // Inline unsafe HTML script tag is detected
    expect(hasUnsafeMarkdownPasteSyntax("Text with inline <script>alert(1)</script> here")).toBe(true)

    expect(normalizePastedMathArtifacts("A→BC\\boxed{A\\to BC}")).toBe("$\\boxed{A\\to BC}$")
    expect(normalizePastedMathArtifacts("```text\nA→BC\\boxed{A\\to BC}\n```")).toBe("```text\nA→BC\\boxed{A\\to BC}\n```")
    expect(normalizePastedMathArtifacts("$$\\boxed{A\\to BC}$$")).toBe("$$\\boxed{A\\to BC}$$")
  })

  it("repairs duplicated visible/TeX forms across CNF-style math without touching prose", async () => {
    const { normalizePastedMathArtifacts } = await import("@underleaf/document-export/markdown-paste-heuristics")
    const cases = [
      ["A→BCA\\to BC B→aB\\to a", "$A\\to BC$ $B\\to a$"],
      ["A→BA\\to B", "$A\\to B$"],
      ["A→aBA\\to aB", "$A\\to aB$"],
      ["A→BCDA\\to BCD", "$A\\to BCD$"],
      ["A→ϵA\\to\\epsilon", "$A\\to\\epsilon$"],
      ["ϵ∈L\\epsilon\\in L", "$\\epsilon\\in L$"],
      ["S→ASAS\\to ASA", "$S\\to ASA$"],
      ["S0→SS\\_0\\to S", "$S\\_0\\to S$"],
      ["10/11\\frac{10}{11}", "$\\frac{10}{11}$"],
      ["10⁄11\\frac{10}{11}", "$\\frac{10}{11}$"],
    ] as const
    for (const [input, expected] of cases) expect(normalizePastedMathArtifacts(input)).toBe(expected)
    expect(normalizePastedMathArtifacts("ordinary \\to text")).toBe("ordinary \\to text")
    expect(normalizePastedMathArtifacts("The TeX macro \\boxed{x^2} draws a box.")).toBe("The TeX macro \\boxed{x^2} draws a box.")
  })

  it("repairs plain-text ChatGPT math artifacts before Markdown deserialization", async () => {
    const editor = makeEditor()
    const event = pasteEvent("CNF rules\n\nA→BC\\boxed{A\\to BC}\n\nS0→ϵ\\boxed{S\\_0\\to\\epsilon}")

    await expect(handleMarkdownPaste(event, editor)).resolves.toBe(true)

    const inserted = editor.insertNodes.mock.calls[0]?.[0] as Array<any>
    const equations = inserted
      .flatMap((node) => node.children ?? [])
      .filter((node) => node.type === "inline_equation")
    expect(equations.map((node) => node.texExpression)).toEqual([
      "\\boxed{A\\to BC}",
      "\\boxed{S\\_0\\to\\epsilon}",
    ])
    expect(event.preventDefault).toHaveBeenCalledTimes(1)
  })

  it("keeps headings and lists when the Markdown holds one stray HTML tag", async () => {
    const editor = makeEditor()
    const event = pasteEvent("# Keys\n\nPress <kbd>Ctrl</kbd> and <span>x</span>.\n\n- a\n- b")
    await expect(handleMarkdownPaste(event, editor)).resolves.toBe(true)
    const inserted = JSON.stringify(editor.insertNodes.mock.calls[0]?.[0])
    expect(inserted).toContain('"type":"h1"')
    expect(inserted).toContain('"listStyleType"')
    expect(inserted).toContain('"code":true')
    expect(inserted).toContain("<span>x</span>")
  })

  it("leaves rich HTML with code in it to the rich paste, links and headings kept", async () => {
    const editor = makeEditor()
    const html = "<h2>Install</h2><p>See <a href=\"https://example.com\">docs</a>.</p><pre><code>npm i x</code></pre>"
    const event = pasteEvent("Install\n\nSee docs.\n\nnpm i x", { html })
    await expect(handleMarkdownPaste(event, editor)).resolves.toBe(false)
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

// Regression cases from the editor audit.
describe('Markdown paste audit', () => {
  it('P01: reads the actual parameterized clipboard MIME key', async () => {
    const editor = makeEditor()
    const event = pasteEvent('fallback')
    Object.assign(event.clipboardData, {
      types: ['text/plain', 'text/markdown; charset=utf-8'],
      getData: (type: string) => type === 'text/markdown; charset=utf-8' ? '# Heading\n\nBody' : type === 'text/plain' ? 'fallback' : '',
    })
    await handleMarkdownPaste(event, editor)
    expect(editor.insertNodes).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ type: 'h1' })]), expect.anything())
  })
  it('P02: respects native Slate fragments embedded in HTML', async () => {
    const editor = makeEditor()
    const event = pasteEvent('# Heading\n\nBody', { html: '<span data-slate-fragment="encoded"># Heading</span>' })
    expect(await handleMarkdownPaste(event, editor)).toBe(false)
  })
  it('P03: does not hijack paste in a non-editable embedded control', async () => {
    const editor = makeEditor()
    const target = document.createElement('div')
    target.contentEditable = 'false'
    target.setAttribute('contenteditable', 'false')
    const event = pasteEvent('# Heading\n\nBody')
    Object.defineProperty(event, 'target', { value: target })
    expect(await handleMarkdownPaste(event, editor)).toBe(false)
  })
  it('P04: inline-code marks receive literal source paste', async () => {
    const { createPlateEditor } = await import('platejs/react')
    const editor = createPlateEditor({ value: [{ type: 'p', children: [{ text: 'code', code: true }] }] })
    editor.tf.select({ path: [0, 0], offset: 2 })
    await handleMarkdownPaste(pasteEvent('# heading\n\n- item'), editor)
    expect(editor.children).toHaveLength(1)
    expect((editor.children[0].children[0] as any).text).toBe('co# heading\n\n- itemde')
  })
  it('P05: math fallback uses the selection captured before lazy import', async () => {
    const editor = makeEditor()
    editor.children[0].children = [{ text: 'ab' }]
    const original = structuredClone(editor.selection)
    const pending = handleMarkdownPaste(pasteEvent('math fallback', { html: '<math>unrecoverable</math>' }), editor)
    editor.selection = { anchor: { path: [0, 0], offset: 1 }, focus: { path: [0, 0], offset: 1 } }
    await pending
    expect(editor.insertText).toHaveBeenCalledWith('math fallback', { at: original })
  })
  it('P06: an async paste follows its target through preceding block insertions', async () => {
    const { createPlateEditor } = await import('platejs/react')
    const editor = createPlateEditor({ value: [{ id: 'target', type: 'p', children: [{ text: '' }] }] })
    editor.tf.select({ path: [0, 0], offset: 0 })
    const pending = handleMarkdownPaste(pasteEvent('# Heading\n\nBody'), editor)
    editor.tf.insertNodes({ id: 'new', type: 'p', children: [{ text: 'keep' }] }, { at: [0] })
    await pending
    expect(editor.children[0]).toMatchObject({ id: 'new', children: [{ text: 'keep' }] })
  })
  it('P07: deleting the paste target never redirects the paste to another block', async () => {
    const { createPlateEditor } = await import('platejs/react')
    const editor = createPlateEditor({ value: [{ id: 'target', type: 'p', children: [{ text: '' }] }, { id: 'other', type: 'p', children: [{ text: 'keep' }] }] })
    editor.tf.select({ path: [0, 0], offset: 0 })
    const pending = handleMarkdownPaste(pasteEvent('# Heading\n\nBody'), editor)
    editor.tf.removeNodes({ at: [0] })
    editor.tf.select({ path: [0, 0], offset: 0 })
    await pending
    expect(editor.children).toEqual([{ id: 'other', type: 'p', children: [{ text: 'keep' }] }])
  })
  it('P08: explicit Markdown MIME supports a single-line heading', async () => {
    const editor = makeEditor()
    await handleMarkdownPaste(pasteEvent('fallback', { markdown: '# Heading', types: ['text/plain', 'text/markdown'] }), editor)
    expect(editor.insertNodes).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ type: 'h1' })]), expect.anything())
  })
})

describe('Browser audit paste regressions', () => {
  it('B24: mid-paragraph plain text paste joins text without splitting blocks', async () => {
    const { createPlateEditor } = await import('platejs/react')
    const editor = createPlateEditor({ value: [{ id: 'p', type: 'p', children: [{ text: 'Hello world' }] }] })
    editor.tf.select({ path: [0, 0], offset: 6 })
    await handleMarkdownPaste(pasteEvent('brave '), editor, undefined, { claimPlainText: true })
    expect(editor.children).toHaveLength(1)
    expect(editor.api.string([0])).toBe('Hello brave world')
  })
  it('B36: inline Markdown pasted in an empty callout stays inside the callout', async () => {
    const { createPlateEditor } = await import('platejs/react')
    const { BaseCalloutPlugin } = await import('@platejs/callout')
    const editor = createPlateEditor({ plugins: [BaseCalloutPlugin], value: [{ id: 'callout', type: 'callout', children: [{ type: 'p', children: [{ text: '' }] }] }] })
    editor.tf.select({ path: [0, 0, 0], offset: 0 })
    await handleMarkdownPaste(pasteEvent('**Inside**'), editor, undefined, { claimPlainText: true })
    expect(editor.children).toHaveLength(1)
    expect(editor.children[0].type).toBe('callout')
    expect(editor.api.string([0])).toBe('Inside')
  })
  it('applies TSV to the latest table after another cell changes and the table moves', async () => {
    const { createPlateEditor } = await import('platejs/react')
    const { TablePlugin, TableRowPlugin, TableCellPlugin } = await import('@platejs/table/react')
    const cells = ['a', 'b', 'c'].map(text => ({ type: 'td', children: [{ type: 'p', children: [{ text }] }] }))
    const editor = createPlateEditor({
      plugins: [TablePlugin, TableRowPlugin, TableCellPlugin],
      value: [{ id: 'table', type: 'table', children: [{ type: 'tr', children: cells }] }],
    })
    editor.tf.select({ path: [0, 0, 0, 0, 0], offset: 0 })
    const pending = handleMarkdownPaste(pasteEvent('A\tB'), editor)
    editor.tf.insertText(' edited', { at: { path: [0, 0, 2, 0, 0], offset: 1 } })
    editor.tf.insertNodes({ id: 'before', type: 'p', children: [{ text: 'keep' }] }, { at: [0] })
    await pending
    expect(editor.api.string([0])).toBe('keep')
    expect([0, 1, 2].map(i => editor.api.string([1, 0, i]))).toEqual(['A', 'B', 'c edited'])
  })
  it('B07: TSV expands a table and distributes cells as a rectangle', async () => {
    const { createPlateEditor } = await import('platejs/react')
    const { TablePlugin, TableRowPlugin, TableCellPlugin } = await import('@platejs/table/react')
    const editor = createPlateEditor({ plugins: [TablePlugin, TableRowPlugin, TableCellPlugin], value: [{ id: 'table', type: 'table', children: [{ type: 'tr', children: [{ type: 'td', children: [{ type: 'p', children: [{ text: '' }] }] }] }] }] })
    editor.tf.select({ path: [0, 0, 0, 0, 0], offset: 0 })
    await handleMarkdownPaste(pasteEvent('A\tB\tC\nD\tE\tF\nG\tH\tI'), editor)
    const rows = editor.children[0].children as any[]
    expect(rows.map(row => row.children.map((cell: any) => editor.api.string(editor.api.findPath(cell))))).toEqual([['A','B','C'], ['D','E','F'], ['G','H','I']])
    expect(editor.children).toHaveLength(1)
  })
})

describe("normalizeBreakTags", () => {
  it("turns <br> into a space inside table rows and a hard break elsewhere, and leaves code alone", async () => {
    const { normalizeBreakTags } = await import("@underleaf/document-export/markdown-paste-heuristics")
    expect(normalizeBreakTags("| a | b |\n|---|---|\n| x | line<br>two |")).toBe("| a | b |\n|---|---|\n| x | line two |")
    expect(normalizeBreakTags("one<br/>two<BR />three")).toBe("one  \ntwo  \nthree")
    expect(normalizeBreakTags("```html\n<br>\n```")).toBe("```html\n<br>\n```")
    expect(normalizeBreakTags("no tags here")).toBe("no tags here")
  })
})
