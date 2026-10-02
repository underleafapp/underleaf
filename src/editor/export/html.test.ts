import { describe, expect, it, vi } from "vitest"

// @platejs/math ships an ESM chunk whose top-level katex CSS import cannot be
// loaded natively by Node under Vitest (see the editor-route smoke tests).
vi.mock("@platejs/math", async () => {
  const { createSlatePlugin } = await import("platejs")
  const stub = (key: string) => createSlatePlugin({ key, node: { isElement: true } })
  return {
    BaseEquationPlugin: stub("equation"),
    BaseInlineEquationPlugin: stub("inline_equation"),
    MathRules: { markdown: () => [] },
    insertEquation: vi.fn(),
    insertInlineEquation: vi.fn(),
    getEquationHtml: () => "",
  }
})

import { htmlToPlateClipboardValue, htmlToPlateValue, plateToHtml, wrapHtmlDocument } from "./html"

const testDocumentValue = [
  { id: "test-h1", type: "h1", children: [{ text: "Golden document" }] },
  {
    id: "test-marks",
    type: "p",
    children: [
      { text: "Plain " },
      { text: "bold", bold: true },
      { text: " and " },
      { text: "italic", italic: true },
      { text: " plus " },
      { text: "inline-code", code: true },
      { text: " and " },
      { type: "a", url: "https://underleaf.dev", target: "_blank", children: [{ text: "link" }] },
    ],
  },
  ...["Lists", "Blocks", "Code", "Math", "Custom"].map((title, index) => ({
    id: `test-h2-${index}`,
    type: "h2",
    children: [{ text: title }],
  })),
  { id: "test-ol", type: "p", indent: 1, listStyleType: "decimal", children: [{ text: "Numbered step" }] },
  { id: "test-todo", type: "p", indent: 1, listStyleType: "todo", checked: true, children: [{ text: "Shipped task" }] },
  { id: "test-quote", type: "blockquote", children: [{ type: "p", children: [{ text: "A quoted line." }] }] },
  { id: "test-hr", type: "hr", children: [{ text: "" }] },
  { id: "test-image", type: "img", url: "https://underleaf.dev/assets/figure.png", children: [{ text: "" }] },
  {
    id: "test-code",
    type: "code_block",
    lang: "ts",
    children: [{ type: "code_line", children: [{ text: "const doc = editor.children" }] }, { type: "code_line", children: [{ text: "save(doc)" }] }],
  },
  {
    id: "test-table",
    type: "table",
    caption: [{ text: "Table caption" }],
    children: [{
      id: "test-row-1",
      type: "tr",
      children: [
        { id: "test-th-1", type: "th", children: [{ type: "p", children: [{ text: "Format" }] }] },
        { id: "test-th-2", type: "th", children: [{ type: "p", children: [{ text: "Round trip" }] }] },
      ],
    }],
  },
] as any

describe("plateToHtml", () => {
  it("keeps inline equations inside the surrounding paragraph in valid HTML", async () => {
    const html = await plateToHtml([{ id: 'paragraph', type: 'p', children: [
      { text: 'Before ' }, { id: 'inline', type: 'inline_equation', texExpression: 'x^2', children: [{ text: '' }] }, { text: ' after' },
    ] }] as any)
    const parsed = new DOMParser().parseFromString(html, 'text/html')
    const equation = parsed.querySelector('[data-block-id="inline"]')!
    expect(equation.tagName).toBe('SPAN')
    expect(equation.querySelector('div')).toBeNull()
    expect(equation.parentElement?.getAttribute('data-block-id')).toBe('paragraph')
    expect(equation.parentElement?.textContent).toContain('Before ')
    expect(equation.parentElement?.textContent).toContain(' after')
  })

  it("preserves literal HTML-like text instead of turning it into markup", async () => {
    const source = '<b>literal</b> & "quotes"'
    const html = await plateToHtml([{ id: 'literal', type: 'p', children: [{ text: source }] }])
    const parsed = new DOMParser().parseFromString(html, 'text/html')
    expect(parsed.querySelector('[data-block-id="literal"]')?.textContent).toBe(source)
    expect(parsed.querySelector('b')).toBeNull()
  })
  it("renders kit static components for the golden document", async () => {
    const html = await plateToHtml(testDocumentValue)

    expect(html).toContain("<h1")
    expect(html).toContain("Golden document")
    expect(html).toContain("<strong>")
    expect(html).toContain("bold")
    expect(html).toContain("<em>")
    expect(html).toContain("italic")
    expect(html).toContain("<code>")
    expect(html).toContain("inline-code")
    expect(html).toContain('href="https://underleaf.dev/"')
    expect(html).toContain("<blockquote")
    expect(html).toContain("<ol")
    expect(html).toContain("<li>")
    expect(html).toContain("<table")
    expect(html).toContain('src="https://underleaf.dev/assets/figure.png"')
    expect(html).toContain("save")
    expect(html).toContain("children")
    expect(html).toContain("Table caption")
  })

  it("preserves block equation captions in static HTML", async () => {
    const html = await plateToHtml([
      { id: "equation", type: "equation", texExpression: "x^2", caption: "Equation caption", children: [{ text: "" }] },
    ] as any)

    expect(html).toContain("Equation caption")
  })

  it("strips editor internals but keeps block identity", async () => {
    const html = await plateToHtml(testDocumentValue)
    expect(html).not.toContain("data-slate")
    expect(html).not.toContain('class="')
    expect(html).toContain('data-block-id="test-h1"')
  })

  it("renders captions for every static media node and tolerates legacy image text", async () => {
    const html = await plateToHtml([
      { id: "image", type: "img", url: "https://underleaf.dev/image.png", caption: "Legacy image caption", children: [{ text: "" }] },
      { id: "video", type: "video", url: "https://underleaf.dev/video.mp4", caption: [{ text: "Video " }, { text: "caption", bold: true }], children: [{ text: "" }] },
      { id: "audio", type: "audio", url: "https://underleaf.dev/audio.mp3", caption: [{ text: "Audio caption" }], children: [{ text: "" }] },
      { id: "file", type: "file", name: "report.pdf", url: "https://underleaf.dev/report.pdf", caption: [{ text: "File caption" }], children: [{ text: "" }] },
      { id: "embed", type: "media_embed", url: "https://www.youtube.com/embed/example", caption: [{ text: "Embed caption" }], children: [{ text: "" }] },
    ] as any)

    expect(html).toContain("Legacy image caption")
    expect(html).toContain("Video caption")
    expect(html).toContain("Audio caption")
    expect(html).toContain("File caption")
    expect(html).toContain('iframe')
    expect(html).toContain("https://www.youtube.com/embed/example")
    expect(html).toContain("Embed caption")
  })
})

describe("htmlToPlateValue", () => {
  it("deserializes headings and marks against the kit plugins", () => {
    const value = htmlToPlateValue(
      "<h1>Title</h1><p>Hello <strong>world</strong></p>",
    )
    expect(value[0]).toMatchObject({ type: "h1", children: [{ text: "Title" }] })
    const p = value[1] as { type: string; children: Array<Record<string, unknown>> }
    expect(p.type).toBe("p")
    expect(p.children.some((c) => c.bold === true && c.text === "world")).toBe(true)
  })

  it("preserves link targets from list content", () => {
    const value = htmlToPlateValue(
      '<ul><li><a href="https://platejs.org">Plate</a></li><li>Second</li></ul>',
    )
    expect(value.length).toBe(2)
    const first = value[0] as { children: Array<Record<string, unknown>> }
    const linkChild = first.children.find((c) => c.type === "a") as
      | { url: string }
      | undefined
    expect(linkChild?.url).toBe("https://platejs.org")
  })

  it("round trips structural nodes from our own export", async () => {
    const html = await plateToHtml(testDocumentValue)
    const value = htmlToPlateValue(html) as Array<{ type: string; children?: unknown[] }>
    const types = new Set(value.map((n) => n.type))
    expect(types.has("h1")).toBe(true)
    expect(types.has("h2")).toBe(true)
    expect(types.has("blockquote")).toBe(true)
    expect(types.has("hr")).toBe(true)
    expect(types.has("img")).toBe(true)
    expect(types.has("code_block")).toBe(true)
    expect(types.has("table")).toBe(true)
    expect(value.filter((n) => n.type === "h2").length).toBe(5)
  })

  it("substitutes variables when options.variables is provided", async () => {
    const value = [
      { id: "text-1", type: "p", children: [{ text: "Welcome, {{user.name}}! Team: {{team-id}}." }] },
    ]
    const html = await plateToHtml(value, {
      variables: [
        { key: "user.name", value: "Antigravity" },
        { key: "team-id", value: "core-dev" },
      ],
    })
    expect(html).toContain("Welcome, Antigravity! Team: core-dev.")
  })
})

describe("htmlToPlateClipboardValue", () => {
  it("turns KaTeX visible text plus TeX annotations into native math nodes", () => {
    const value = htmlToPlateClipboardValue(
      `<h2>CNF rules</h2>
       <p>Valid: <strong>A</strong>
         <span class="katex">
           <span class="katex-mathml"><math><semantics><annotation encoding="application/x-tex">\\boxed{A\\to BC}</annotation></semantics></math></span>
           <span class="katex-html">A→BC</span>
         </span>
       </p>
       <div class="katex-display">
         <span class="katex"><math display="block"><semantics><annotation encoding="application/x-tex">\\boxed{S_0\\to\\epsilon}</annotation></semantics></math></span>
         <span class="katex-html">S₀→ϵ</span>
       </div>`,
      ["existing-id"],
    )

    expect(value).not.toBeNull()
    expect(value?.map((node) => node.type)).toEqual(["h2", "p", "equation"])
    const paragraph = value?.[1] as { children: Array<Record<string, unknown>> }
    expect(paragraph.children).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "inline_equation", texExpression: "\\boxed{A\\to BC}" }),
    ]))
    expect(value?.[2]).toMatchObject({ type: "equation", texExpression: "\\boxed{S_0\\to\\epsilon}" })
    expect(JSON.stringify(value)).not.toContain("A→BC")
    expect(JSON.stringify(value)).not.toContain("S₀→ϵ")

    const ids = new Set<string>()
    const visit = (node: unknown) => {
      if (!node || typeof node !== "object") return
      if (Array.isArray(node)) {
        node.forEach(visit)
        return
      }
      const record = node as { id?: unknown; children?: unknown }
      if (typeof record.id === "string") {
        expect(record.id).not.toBe("existing-id")
        expect(ids.has(record.id)).toBe(false)
        ids.add(record.id)
      }
      visit(record.children)
    }
    visit(value)
  })

  it("supports MathJax data attributes and leaves ordinary HTML without math alone", () => {
    const value = htmlToPlateClipboardValue(
      `<p>Inline <span class="math-inline" data-latex="\\epsilon\\in L">ε∈L</span></p>`,
      [],
    )
    expect(value?.[0]).toMatchObject({
      type: "p",
      children: [
        { text: "Inline " },
        expect.objectContaining({ type: "inline_equation", texExpression: "\\epsilon\\in L" }),
      ],
    })
    expect(htmlToPlateClipboardValue("<p><strong>ordinary</strong> HTML</p>", [])).toBeNull()
  })

  it("recovers descendant MathJax attributes and display whitespace", () => {
    const value = htmlToPlateClipboardValue(
      `<p>\n        <mjx-container display="true"><span data-latex="\\boxed{S_0\\to\\epsilon}">S₀→ϵ</span></mjx-container>\n      </p>`,
      [],
    )
    expect(value).toHaveLength(1)
    expect(value?.[0]).toMatchObject({ type: "equation", texExpression: "\\boxed{S_0\\to\\epsilon}" })
  })
})

describe("wrapHtmlDocument", () => {
  it("does not interpolate arbitrary font CSS or unsafe title markup", () => {
    const html = wrapHtmlDocument("<p>Body</p>", {
      title: "A & <B>",
      fontFamily: 'x"; color:red; } body { display:none } /*',
    })
    expect(html).toContain("A &amp; &lt;B&gt;")
    expect(html).not.toContain("color:red")
    expect(html).toContain('font-family: "Latin Modern Roman";')
  })
})
