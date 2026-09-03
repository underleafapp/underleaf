import { afterAll, describe, expect, it, vi } from "vitest"

vi.mock("@platejs/math", async () => {
  const { createSlatePlugin } = await import("@platejs/core")
  const stub = (key: string) => createSlatePlugin({ key })
  return {
    BaseEquationPlugin: stub("equation"),
    BaseInlineEquationPlugin: stub("inline_equation"),
    MathRules: { markdown: () => [] },
  }
})

import { stopWasmServer, TINY_PNG } from "@/test/typst-wasm-server"
import { assertSuccessfulMarkdownCompile, compileMarkdown } from "@/test/markdown-typst-harness"

// Markdown imports need the exact same asset path the generated Typst source
// references. This keeps image tests deterministic and offline.
const IMAGE = { path: "/images/figure.png", data: TINY_PNG }

afterAll(() => stopWasmServer())

const markdownCases = [
  ["empty", ""],
  ["whitespace and line endings", "\ufeff  \r\n\r\nText\r\n"],
  ["headings and marks", "# Title\n\n## Subtitle\n\n**bold** *italic* ~~strike~~ `code` and [link](https://example.com)"],
  ["special characters and entities", "Text # $ [ ] < > * _ @ ` \\ &amp; &lt; &quot;"],
  ["nested lists", "- parent\n  - child\n    1. deep\n\n1. ordered\n   1. nested"],
  ["task lists", "- [x] Done\n- [ ] Open"],
  ["blockquote and rule", "> quoted\n>\n> second\n\n---"],
  ["gfm table", "| Name | Value |\n| :--- | ---: |\n| **A** | `1` |\n| B | 2 |"],
  ["loose list blocks", "- first\n\n  second paragraph\n- item\n  > quote\n- final"],
  ["fenced code", "~~~typescript\nconst value = `ticks`;\n~~~"],
  ["code containing long fence", "````text\n```\n````"],
  ["inline math", "Energy is $E = mc^2$ and $\\frac{a}{b}$."],
  ["display math", "$$\\int_0^1 x \\, dx = \\frac{1}{2}$$"],
  ["math delimiters", "Inline \\(x^2\\) and display \\[y^2\\]."],
  ["dollar amounts", "The prices are $50 and the discount is $20."],
  ["html and underline", "<u>underlined</u> &copy; <span>literal-ish</span>"],
  ["block callout with rich Markdown", '<callout variant="tip">\n\n**Tip:** formatted content\n\n</callout>'],
  ["emoji and unicode", "こんにちは — مرحبًا — 👩🏽‍💻 — é — \u200b"],
  ["malformed delimiters", "**open *nested [link( and `code\n\n\\frac{x"],
  ["long prose", `${"safe text with **marks** and $x^2$ ".repeat(200)}`],
] as const

describe("Markdown to Typst end-to-end contract", { timeout: 120_000 }, () => {
  it.each(markdownCases)("compiles %s", async (_name, markdown) => {
    const result = await compileMarkdown(markdown, { title: "Markdown corpus" })
    assertSuccessfulMarkdownCompile(result)
    expect(result.value.every((node) => typeof (node as any).id === "string")).toBe(true)
    expect(result.sourceMap.every((entry) => entry.startLine <= entry.endLine)).toBe(true)
  })

  it("compiles a mapped Markdown image without network access", async () => {
    const result = await compileMarkdown("![Figure](/images/figure.png)", {}, [IMAGE])
    assertSuccessfulMarkdownCompile(result)
    expect(result.source).toContain('image("/images/figure.png"')
  })

  it("does not throw for deterministic adversarial Markdown", async () => {
    const fragments = ["#", "*", "_", "`", "~", "$", "\\", "[", "]", "{", "}", "<", ">", "\u0000", "🙂"]
    for (let seed = 0; seed < 24; seed++) {
      const markdown = Array.from({ length: 40 }, (_, index) => fragments[(seed * 17 + index * 13) % fragments.length]).join("")
      const result = await compileMarkdown(`${markdown}\n\n- ${markdown}`)
      assertSuccessfulMarkdownCompile(result)
    }
  })
})
