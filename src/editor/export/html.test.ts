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
    expect(html).toContain("<strong")
    expect(html).toContain("bold")
    expect(html).toContain("<em")
    expect(html).toContain("italic")
    expect(html).toContain("<code")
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
    expect(html).toContain('id="block-test-h1"')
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
  it('round trips list markers, inline marks, task state and explicit numbering', async () => {
    const value = [
      { type: 'p', listStyleType: 'disc', indent: 1, children: [{ text: 'Bullet', bold: true }] },
      { type: 'p', listStyleType: 'todo', checked: true, indent: 1, children: [{ text: 'Finished' }] },
      { type: 'p', listStyleType: 'decimal', listRestart: 7, indent: 1, children: [{ text: 'Seventh' }] },
    ]
    const restored = htmlToPlateValue(await plateToHtml(value))
    expect(restored).toHaveLength(3)
    expect(restored[0]).toMatchObject({ listStyleType: 'disc', children: [{ text: 'Bullet', bold: true }] })
    expect(restored[1]).toMatchObject({ listStyleType: 'todo', checked: true, children: [{ text: 'Finished' }] })
    expect(restored[2]).toMatchObject({ listStyleType: 'decimal', listRestart: 7, children: [{ text: 'Seventh' }] })
  })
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


describe('Browser audit HTML regressions', () => {
  it('B13/B38: imported images retain descriptive alt and pixel width', () => {
    expect(htmlToPlateValue('<img src="https://example.com/a.png" alt="A red dot" width="150">')[0]).toMatchObject({ type: 'img', alt: 'A red dot', width: 150 });
  });
  it('B25–B28: imported table dimensions, cell styles and alignment survive deserialization', () => {
    const table = htmlToPlateValue('<table style="width:600px"><tr style="height:100px"><td style="border:3px solid red;text-align:right;background:rgb(0, 0, 255)">A</td><td>B</td><td>C</td></tr></table>')[0] as any;
    expect(table.colSizes).toEqual([200,200,200]);
    expect(table.children[0].size).toBe(100);
    expect(table.children[0].children[0]).toMatchObject({ align: 'right', background: 'rgb(0, 0, 255)', borders: { top: { size: 3, color: 'red' } } });
  });
  it('B21: ordered HTML list start and item values retain restarts', () => {
    const value = htmlToPlateValue('<ol start="5"><li>Five</li><li value="9">Nine</li></ol>');
    expect(value[0]).toMatchObject({ listRestart: 5 });
    expect(value[1]).toMatchObject({ listRestart: 9 });
  });
  it('B39: exported equations have one visible MathML representation', async () => {
    const doc = new DOMParser().parseFromString(await plateToHtml([{ id: 'math', type: 'equation', texExpression: 'x^2', children: [{ text: '' }] }] as any), 'text/html');
    expect(doc.querySelectorAll('math')).toHaveLength(1);
    expect(doc.querySelector('.katex-html')).toBeNull();
  });
  it('B40/B45: exported columns and callouts retain inline layout without app CSS', async () => {
    const doc = new DOMParser().parseFromString(await plateToHtml([{ id: 'cols', type: 'column_group', children: [{ id: 'col', type: 'column', width: '50%', children: [{ type: 'p', children: [{ text: 'Column' }] }] }] }, { id: 'callout', type: 'callout', children: [{ type: 'p', children: [{ text: 'Note' }] }] }] as any), 'text/html');
    expect(doc.querySelector('[data-block-id="cols"] > div')?.getAttribute('style')).toContain('display:flex');
    expect(doc.querySelector('[data-block-id="callout"]')?.getAttribute('style')).toContain('background-color');
    expect(doc.querySelector('[data-block-id="callout"] > div')?.getAttribute('style')).toContain('display:flex');
  });
  it('B41: exported chart bars have sized positioned parents without utility CSS', async () => {
    const html = await plateToHtml([{ id: 'chart', type: 'barchart', labels: ['A'], datasets: [{ label: 'S', data: [-5] }], children: [{ text: '' }] }] as any);
    // Exported charts are the shared, self-sized SVG: no utility CSS is needed to lay the bars out.
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const chart = doc.querySelector('[role="img"]')!;
    expect(chart.getAttribute('aria-label')).toBe('Bar chart; S: A -5');
    const svg = chart.querySelector('svg')!;
    expect(svg.getAttribute('viewBox')).toBe('0 0 640 380');
    // Bars take the document's chart palette, as in print.
    expect(svg.querySelector('path')).not.toBeNull();
  });
  it('B42/B34: TOC entries are anchors pointing to headings with depth-six indentation', async () => {
    const html = await plateToHtml([{ id: 'toc', type: 'toc', depth: 6, children: [{ text: '' }] }, { id: 'deep', type: 'h6', children: [{ text: 'Deep' }] }] as any);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const link = doc.querySelector('a[href="#block-deep"]')!;
    expect(link.getAttribute('style')).toContain('padding-left:120px');
    expect(doc.getElementById('block-deep')).not.toBeNull();
  });
  it('B43: exported task markers belong inside an unordered task item', async () => {
    const html = await plateToHtml([{ id: 'task', type: 'p', listStyleType: 'todo', checked: true, children: [{ text: 'Done' }] }] as any);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(doc.querySelector('ol')).toBeNull();
    expect(doc.querySelector('ul > li [aria-label="Completed task"]')).not.toBeNull();
    expect(html).toContain('text-decoration:line-through');
  });
  it('B46/B47/B51: standalone style fits drawings, preserves caption lines and prints page breaks', async () => {
    const html = wrapHtmlDocument(await plateToHtml([{ id: 'break', type: 'pagebreak', children: [{ text: '' }] }, { id: 'image', type: 'img', url: '/image.png', caption: 'First\nSecond', children: [{ text: '' }] }] as any));
    expect(html).toContain('svg { max-width: 100%; height: auto; }');
    expect(html).toContain('white-space:pre-wrap');
    expect(html).toContain('break-before:page');
    expect(html).not.toContain('Page Break');
  });
  it('B48: footnote references and definitions have working forward and back anchors', async () => {
    const html = await plateToHtml([{ id: 'refs', type: 'p', children: [{ id: 'ref', type: 'footnoteReference', identifier: '1', children: [{ text: '' }] }] }, { id: 'def', type: 'footnoteDefinition', identifier: '1', children: [{ type: 'p', children: [{ text: 'Note' }] }] }] as any);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(doc.getElementById('footnote-1')).not.toBeNull();
    expect(doc.querySelector('a[href="#footnote-1"]')).not.toBeNull();
    expect(doc.getElementById('footnote-ref-ref')).not.toBeNull();
    expect(doc.querySelector('a[href="#footnote-ref-ref"]')).not.toBeNull();
  });
});

it('B44: syntax token colors adapt to light and dark themes in standalone HTML', async () => {
  const codeHtml = await plateToHtml([{ id: 'code', type: 'code_block', lang: 'js', children: [{ type: 'code_line', children: [{ text: 'const answer = 42;' }] }] }] as any)
  expect(codeHtml).toContain('hljs-keyword')
  expect(codeHtml).toContain('ul-code-wrap')
  expect(codeHtml).toContain('ul-code-lang')
  const light = wrapHtmlDocument(codeHtml)
  expect(light).toContain('.hljs-keyword')
  expect(light).toContain('color: #cf222e')
  expect(light).toContain('.hljs-addition')
  expect(light).toContain('.hljs-deletion')
  const dark = wrapHtmlDocument(codeHtml, { publishing: { style: { surface: 'charcoal' } } })
  expect(dark).toContain('data-theme="dark"')
  expect(dark).toContain('color: #ff7b72')
});

describe('HTML export visual fidelity', () => {
  it('renders Mermaid diagrams as themed inline SVGs and falls back to source on invalid syntax', async () => {
    const html = await plateToHtml([
      { id: 'diag', type: 'mermaid', source: 'graph TD\n  A[Start] --> B[End]', caption: 'Flow', children: [{ text: '' }] },
      { id: 'bad', type: 'mermaid', source: 'not valid mermaid {{{', children: [{ text: '' }] },
    ] as any, { publishing: { theme: 'report', style: { accent: '#0f766e' } } })
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const diagram = doc.querySelector('[data-block-id="diag"]')!
    expect(diagram.querySelector('figure.ul-diagram svg')).not.toBeNull()
    expect(diagram.querySelector('figcaption')?.textContent).toBe('Flow')
    expect(diagram.querySelector('svg')?.outerHTML).toContain('#0f766e')
    const fallback = doc.querySelector('[data-block-id="bad"]')!
    expect(fallback.querySelector('pre')?.textContent).toContain('not valid mermaid')
  })

  it('preserves callout border, variant, and dark-mode overrides without breaking custom backgrounds', async () => {
    const html = await plateToHtml([
      { id: 'c1', type: 'callout', variant: 'warning', children: [{ type: 'p', children: [{ text: 'Careful' }] }] },
      { id: 'c2', type: 'callout', backgroundColor: '#112233', children: [{ type: 'p', children: [{ text: 'Custom' }] }] },
    ] as any)
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const c1 = doc.querySelector('[data-block-id="c1"]')!
    expect(c1.getAttribute('role')).toBe('note')
    expect(c1.getAttribute('data-callout-variant')).toBe('warning')
    expect(c1.getAttribute('style')).toContain('border-left')
    expect(c1.hasAttribute('data-custom-bg')).toBe(false)
    const c2 = doc.querySelector('[data-block-id="c2"]')!
    expect(c2.getAttribute('data-custom-bg')).toBe('true')
    const dark = wrapHtmlDocument(html, { publishing: { style: { surface: 'midnight' } } })
    expect(dark).toContain('[data-callout-variant="warning"]:not([data-custom-bg])')
  })

  it('aligns top-level todo items cleanly without negative margin clipping', async () => {
    const html = await plateToHtml([
      { id: 't0', type: 'p', listStyleType: 'todo', indent: 0, checked: false, children: [{ text: 'Zero indent' }] },
      { id: 't1', type: 'p', listStyleType: 'todo', checked: true, children: [{ text: 'Default indent' }] },
    ] as any)
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const [zeroCheck, defaultCheck] = Array.from(doc.querySelectorAll('.ul-todo-check')) as HTMLElement[]
    expect(zeroCheck?.style.marginLeft).toBe('')
    expect(defaultCheck?.style.marginLeft).toBe('-24px')
  })

  it('numbers headings and styles TOC and bibliography from publishing settings', async () => {
    const html = await plateToHtml([
      { id: 'toc', type: 'toc', title: 'Contents', style: 'minimal', children: [{ text: '' }] },
      { id: 'h1', type: 'h1', children: [{ text: 'Intro' }] },
      { id: 'p', type: 'p', children: [{ text: 'See ' }, { id: 'cite', type: 'cite', keys: ['k1'], children: [{ text: '' }] }] },
      { id: 'bib', type: 'bibliography', style: 'ieee', entries: [{ key: 'k1', type: 'book', title: 'Design', authors: ['Lee, Kim'], year: 2024 }], children: [{ text: '' }] },
    ] as any, { publishing: { headingNumbering: '1.1' } })
    const doc = new DOMParser().parseFromString(html, 'text/html')
    expect(doc.querySelector('[data-block-id="h1"] .ul-heading-number')?.textContent).toBe('1')
    expect(doc.querySelector('.ul-toc.ul-toc-style-minimal .ul-toc-title')?.textContent).toBe('Contents')
    expect(doc.querySelector('.ul-toc-number')?.textContent).toBe('1')
    expect(doc.querySelector('.ul-bibliography-title')?.textContent).toBe('References')
    expect(doc.querySelector('.ul-bib.ul-bib-numeric .ul-bib-item')).not.toBeNull()
  })

  it('marks hand-styled tables with data-styled and leaves plain tables themeable', async () => {
    const html = await plateToHtml([
      { id: 'plain', type: 'table', children: [{ id: 'r1', type: 'tr', children: [{ id: 'c1', type: 'td', children: [{ type: 'p', children: [{ text: 'A' }] }] }] }] },
      { id: 'styled', type: 'table', children: [{ id: 'r2', type: 'tr', children: [{ id: 'c2', type: 'td', background: '#fef3c7', children: [{ type: 'p', children: [{ text: 'B' }] }] }] }] },
    ] as any)
    const doc = new DOMParser().parseFromString(html, 'text/html')
    expect(doc.querySelector('[data-block-id="plain"] table')?.hasAttribute('data-styled')).toBe(false)
    expect(doc.querySelector('[data-block-id="styled"] table')?.getAttribute('data-styled')).toBe('true')
  })

  it('emits full-bleed cover print CSS, inherits cover title color, and keeps strict zero-JS CSP', () => {
    const html = wrapHtmlDocument('<p>Body</p>', {
      title: 'Deck',
      author: 'Grace <Hopper>',
      description: 'Notes & findings',
      publishing: {
        coverPage: { enabled: true },
        coverFullBleed: true,
        coverBackground: '#16181d',
        pageSize: 'A4',
        header: true,
        footer: true,
        footerText: 'Confidential',
      },
      hasCover: true,
    })
    expect(html).toContain("default-src 'none'; style-src 'unsafe-inline'; font-src data:")
    expect(html).not.toContain('<script')
    expect(html).toContain('@page cover { margin: 0; }')
    expect(html).toContain('.ul-cover .ul-cover-title { color: inherit; }')
    expect(html).toContain('content: "Confidential"')
    expect(html).toContain('Grace &lt;Hopper&gt;')
    expect(html).toContain('Notes &amp; findings')
    expect(html).toContain('.ul-toc-level-2, .ul-toc-level-3, .ul-toc-level-4, .ul-toc-level-5, .ul-toc-level-6 { padding-left: 0; }')
  })
});

describe('second browser audit HTML regressions', () => {
  const media = (type: string, extra: any = {}) => ({ id: `own-${type}`, type, url: 'https://example.com/media', width: 240, align: 'right', caption: [{ text: 'Caption' }], children: [{ text: '' }], ...extra })
  it.each(['video', 'audio', 'file', 'media_embed'])('round trip restores %s properties instead of an empty media block', async type => {
    const node = media(type, type === 'file' ? { name: 'Report.txt' } : {})
    const value = htmlToPlateValue(await plateToHtml([node] as any))
    expect(value).toHaveLength(1)
    expect(value[0]).toMatchObject(node)
  })
  it('round trip restores dates and raw date badges', async () => {
    const value = [{ id: 'dates-own', type: 'p', children: [{ text: 'Before ' }, { id: 'd1', type: 'date', date: '2026-10-02', children: [{ text: '' }] }, { text: ' and ' }, { id: 'd2', type: 'date', rawDate: 'Someday', children: [{ text: '' }] }] }]
    expect(htmlToPlateValue(await plateToHtml(value as any))).toEqual(value)
  })
  it('round trip retains chart data and settings', async () => {
    const node = media('barchart', { title: 'Chart', caption: 'Caption', labels: ['A', 'B'], datasets: [{ label: 'Net', data: [4, -2], color: '#123456' }], showValues: true, barRadius: 12 })
    expect(htmlToPlateValue(await plateToHtml([node] as any))[0]).toMatchObject(node)
  })
  it('code round trip excludes the language label and preserves source line breaks', async () => {
    const value = [{ id: 'own-code', type: 'code_block', lang: 'js', children: [{ id: 'line1', type: 'code_line', children: [{ text: 'const x = 1;' }] }, { id: 'line2', type: 'code_line', children: [{ text: '  print(x);' }] }] }]
    const [code] = htmlToPlateValue(await plateToHtml(value as any))
    expect(code.lang).toBe('js')
    expect(code.children.map((line: any) => line.children[0].text)).toEqual(['const x = 1;', '  print(x);'])
  })
  it('partial HTML copies use selected text rather than hidden source children', async () => {
    const source = await plateToHtml([{ id: 'partial', type: 'p', children: [{ text: 'Visible selected. Hidden remainder.' }] }])
    const selected = source.replace('Visible selected. Hidden remainder.', 'Visible selected.')
    expect(htmlToPlateValue(selected)[0].children).toEqual([{ text: 'Visible selected.' }])
    const pasted = htmlToPlateClipboardValue(selected, ['partial'])!
    expect(pasted[0].id).not.toBe('partial')
  })
  it('untrusted metadata cannot inject children or bypass validation', () => {
    const encoded = encodeURIComponent(JSON.stringify({ type: 'p', children: [{ text: 'Injected' }] }))
    const parsed = htmlToPlateValue(`<div data-underleaf-node="${encoded}">Selected</div>`)
    expect(parsed[0].children).toEqual([{ text: 'Selected' }])
    expect(htmlToPlateClipboardValue('<p data-underleaf-node="%invalid">Safe text</p>', [])).toBeNull()
  })
  it('HTML maps font slugs to installed family names and preserves spacing in display', async () => {
    const html = await plateToHtml([{ id: 'family', type: 'p', fontFamily: 'source-serif-4', children: [{ text: 'A   B\nC' }] }])
    const element = new DOMParser().parseFromString(html, 'text/html').querySelector('[data-block-id="family"]') as HTMLElement
    expect(element.style.fontFamily).toBe('"Source Serif 4"')
    expect(htmlToPlateValue(html)[0].fontFamily).toBe('source-serif-4')
    expect(wrapHtmlDocument(html)).toContain('white-space: pre-wrap')
  })
})

it('B85/B86/B87/B88/B89/B92: standalone media and table layouts remain contained and preserve settings', async () => {
  const html = await plateToHtml([
    { id: 'right', type: 'img', width: 2000, align: 'right', url: '/image.png', children: [{ text: '' }] },
    { id: 'table', type: 'table', colSizes: [300, 500], children: [{ id: 'row', type: 'tr', children: [0, 1].map(i => ({ id: `cell-${i}`, type: 'td', children: [{ id: `p-${i}`, type: 'p', children: [{ text: 'Cell' }] }] })) }] },
    { id: 'dash', type: 'hr', variant: 'dashed', children: [{ text: '' }] },
    { id: 'space', type: 'hr', variant: 'spacer', children: [{ text: '' }] },
    { id: 'line', type: 'p', lineHeight: 1.5, children: [{ text: 'Line height' }] },
  ] as any)
  const doc = new DOMParser().parseFromString(html, 'text/html')
  expect((doc.querySelector('[data-block-id="right"]') as HTMLElement).style.textAlign).toBe('right')
  expect((doc.querySelector('figure') as HTMLElement).style.maxWidth).toBe('100%')
  expect((doc.querySelector('figure') as HTMLElement).style.display).toBe('inline-block')
  expect((doc.querySelector('[data-block-id="table"]') as HTMLElement).style.overflowX).toBe('auto')
  expect(Array.from(doc.querySelectorAll('col'), col => col.style.width)).toEqual(['37.5%', '62.5%'])
  expect(htmlToPlateValue(html).find(node => node.type === 'table')).toMatchObject({ colSizes: [300, 500] })
  expect(htmlToPlateValue(doc.querySelector('table')!.outerHTML)[0]).toMatchObject({ colSizes: [37.5, 62.5] })
  // jsdom drops a border shorthand whose color is a var(), so read the style text.
  expect((doc.querySelector('[data-block-id="dash"] hr') as HTMLElement).getAttribute('style')).toContain('dashed')
  expect((doc.querySelector('[data-block-id="space"] hr') as HTMLElement).style.background).toBe('transparent')
  expect((doc.querySelector('[data-block-id="line"]') as HTMLElement).style.lineHeight).toBe('1.5')
  expect(wrapHtmlDocument('')).toContain('.slate-video video, .slate-audio audio, .slate-media_embed iframe { width: 100%; max-width: 100%; }')
})
it('B83: selected HTML text keeps tabs, repeated spaces and soft breaks on reimport', async () => {
  const text = 'Spaced   words\tand tabs\nsoft break'
  expect(htmlToPlateValue(await plateToHtml([{ id: 'spaces', type: 'p', children: [{ text }] }]))[0].children).toEqual([{ text }])
})

it('resolves CSL citations and samples plot curves before static export', async () => {
  const stub = [{ text: '' }]
  const html = await plateToHtml([
    { id: 'p', type: 'p', children: [{ text: 'See ' }, { id: 'cite', type: 'cite', keys: ['k'], children: stub }] },
    { id: 'callout', type: 'callout', children: [
      { id: 'bib', type: 'bibliography', style: 'apa', entries: [{ key: 'k', type: 'book', title: 'On graphs', authors: ['Lee, Kim'], year: 2021 }], children: stub },
    ] },
    { id: 'plot', type: 'plot', functions: [{ expression: '2x^2' }], children: stub },
  ])
  const document = new DOMParser().parseFromString(html, 'text/html')
  expect(document.querySelector('[data-block-id="p"]')?.textContent).toContain('See (Lee, 2021)')
  expect(document.querySelector('li i')?.textContent).toBe('On graphs')
  expect(document.querySelector('svg path')?.getAttribute('d')).toMatch(/^M/)
})
