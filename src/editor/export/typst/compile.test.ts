import { File as NodeFile, Blob as NodeBlob } from 'node:buffer'
import { afterAll, describe, expect, it, vi } from "vitest"
import { compileWithRealTypst, pdfHasMagic, stopWasmServer, TINY_PNG } from "@/test/typst-wasm-server"
import { plateToTypst } from "./serialize-document"
import { TYPST_BLOCK_TYPES } from "./contract"
import { resolvePlateMedia, resetProcessedMediaCache } from './media'

afterAll(() => stopWasmServer())

it('fetches an uploaded image and compiles its resolved bytes to a PDF', async () => {
  vi.stubGlobal('File', NodeFile)
  vi.stubGlobal('fetch', vi.fn(async () => ({
    ok: true,
    blob: async () => new NodeBlob([TINY_PNG], { type: 'image/png' }),
  })))
  resetProcessedMediaCache()
  try {
    const value = [{ id: 'uploaded-image', type: 'img', url: '/api/uploads/photo', children: [{ text: '' }] }]
    const { assetManifest, images } = await resolvePlateMedia(value)
    expect(assetManifest.diagnostics).toEqual([])
    expect(images).toHaveLength(1)
    const { source } = plateToTypst(value, { assets: assetManifest.byNodeId })
    expect(source).not.toContain('/api/uploads/')
    const outcome = await compileWithRealTypst(source, await Promise.all(images.map(async ({ id, file }) => ({
      path: `/images/${id}.png`,
      data: new Uint8Array(await file.arrayBuffer()),
    }))))
    expect(outcome.hasError, JSON.stringify(outcome.diagnostics)).toBe(false)
    expect(pdfHasMagic(outcome.pdf)).toBe(true)
  } finally {
    vi.unstubAllGlobals()
    resetProcessedMediaCache()
  }
}, 120_000)

const compileCases = [
  { id: "compile-heading", type: "h1", children: [{ text: "Heading" }] },
  { id: "compile-paragraph", type: "p", children: [{ text: "Paragraph" }] },
  { id: "compile-dismissed-slash-command", type: "p", children: [{ text: "/" }] },
  { id: "compile-h3", type: "h3", children: [{ text: "Heading 3" }] },
  { id: "compile-h4", type: "h4", children: [{ text: "Heading 4" }] },
  { id: "compile-h5", type: "h5", children: [{ text: "Heading 5" }] },
  { id: "compile-h6", type: "h6", children: [{ text: "Heading 6" }] },
  { id: "compile-page-break", type: "pagebreak", children: [{ text: "" }] },
  { id: "compile-quote", type: "blockquote", children: [{ type: "p", children: [{ text: "Quoted" }] }] },
  { id: "compile-code", type: "code_block", lang: "ts", children: [{ type: "code_line", children: [{ text: "const x = 1" }] }] },
  { id: "compile-table", type: "table", children: [] },
  { id: "compile-equation", type: "equation", texExpression: "x^2", children: [{ text: "" }] },
  { id: "compile-inline-equation", type: "inline_equation", texExpression: "x^2", children: [{ text: "" }] },
  { id: "compile-chart", type: "barchart", labels: ["A"], datasets: [{ label: "Series", data: [1] }], children: [{ text: "" }] },
  { id: "compile-mermaid", type: "mermaid", source: "flowchart LR\\nA-->B", children: [{ text: "" }] },
  { id: "compile-image-alias", type: "img", children: [{ text: "" }] },
  { id: "compile-drawing", type: "drawing", strokes: [], children: [{ text: "" }] },
  {
    id: "compile-image",
    type: "img",
    width: "75%",
    align: "end",
    children: [{ text: "" }],
  },
]

const edgeCases = [
  ...["info", "warning", "tip", "note", "success", "error", "danger"].map((variant, index) => ({
    id: `edge-callout-${index}`,
    type: "callout",
    variant,
    children: [{ type: "p", children: [{ text: "Rich", bold: true }, { text: " content" }] }],
  })),
  {
    id: "edge-footnotes",
    type: "p",
    children: [
      { text: "Reference" },
      { type: "footnoteReference", identifier: "edge", children: [{ text: "edge" }] },
    ],
  },
  {
    id: "edge-footnote-definition",
    type: "footnoteDefinition",
    identifier: "edge",
    children: [{ type: "p", children: [{ text: "Definition", italic: true }] }],
  },
  { id: "edge-hr-dashed", type: "hr", variant: "dashed", children: [{ text: "" }] },
  { id: "edge-hr-dotted", type: "hr", variant: "dotted", children: [{ text: "" }] },
  { id: "edge-hr-thick", type: "hr", variant: "thick", children: [{ text: "" }] },
  { id: "edge-hr-spacer", type: "hr", variant: "spacer", children: [{ text: "" }] },
  {
    id: "edge-table",
    type: "table",
    caption: [{ text: "Table caption", underline: true }],
    colSizes: [80, 140],
    children: [{ type: "tr", children: [
      { type: "th", colSpan: 2, children: [{ type: "p", children: [{ text: "Header" }] }] },
      { type: "td", rowSpan: 2, children: [{ type: "p", children: [{ text: "Cell" }] }] },
    ] }],
  },
  {
    id: "edge-table-rich-caption",
    type: "table",
    caption: [{ type: "p", children: [{ text: "Rich caption", bold: true }] }],
    children: [{ type: "table_row", children: [{ type: "table_cell", children: [{ type: "p", children: [{ text: "Cell" }] }] }] }],
  },
  {
    id: "edge-columns",
    type: "column_group",
    children: [
      { type: "column", width: "30%", children: [{ type: "p", children: [{ text: "Left" }] }] },
      { type: "column", width: "70%", children: [{ type: "p", children: [{ text: "Right" }] }] },
    ],
  },
  { id: "edge-video", type: "video", url: "https://example.com/video", caption: [{ text: "Video" }], children: [{ text: "" }] },
  { id: "edge-audio", type: "audio", url: "https://example.com/audio", children: [{ text: "" }] },
  { id: "edge-file", type: "file", url: "https://example.com/file", name: "file.pdf", children: [{ text: "" }] },
  { id: "edge-embed", type: "media_embed", url: "https://example.com/embed", children: [{ text: "" }] },
  { id: "edge-placeholder", type: "placeholder", name: "upload.png", children: [{ text: "" }] },
  {
    id: "edge-chart",
    type: "barchart",
    labels: ["A", "B"],
    datasets: [{ label: "Series", data: [-2, 3], color: "#123456" }],
    showValues: true,
    caption: "Chart caption",
    children: [{ text: "" }],
  },
] as any[]

const contractFixtures = TYPST_BLOCK_TYPES.map((type, index) => {
  const fixture: Record<string, unknown> = {
    id: `contract-${index}-${type}`,
    type,
    children: [{ text: `${type} content` }],
  }
  if (type === "table") fixture.children = []
  if (type === "column_group") fixture.children = [{ type: "column", children: [{ text: "Column" }] }]
  if (type === "callout") fixture.children = [{ type: "p", children: [{ text: "Callout" }] }]
  if (type === "blockquote") fixture.children = [{ type: "p", children: [{ text: "Nested" }] }]
  if (type === "barchart") {
    fixture.labels = ["A"]
    fixture.datasets = [{ label: "Series", data: [1] }]
  }
  if (type === "equation" || type === "inline_equation") fixture.texExpression = "x^2"
  if (type === "footnoteReference" || type === "footnote") fixture.identifier = "missing"
  if (type === "mermaid") fixture.source = "flowchart LR\\nA-->B"
  if (type === "drawing") fixture.strokes = []
  return fixture
})

describe("Plate to Typst compilation", { timeout: 120_000 }, () => {
  it("compiles the complete block matrix together", async () => {
    const { source } = plateToTypst(compileCases as any)
    const outcome = await compileWithRealTypst(source)

    expect(outcome.hasError, JSON.stringify(outcome.diagnostics)).toBe(false)
    expect(pdfHasMagic(outcome.pdf)).toBe(true)
  })

  it.each(compileCases.map((node) => [node.id ?? node.type, node] as const))(
    "compiles %s",
    async (_name, node) => {
      const { source } = plateToTypst([node] as any)
      const outcome = await compileWithRealTypst(source)

      expect(outcome.hasError, JSON.stringify(outcome.diagnostics)).toBe(false)
      expect(pdfHasMagic(outcome.pdf)).toBe(true)
    },
  )

  it("compiles the extended block and edge-case matrix", async () => {
    const { source, diagnostics } = plateToTypst(edgeCases as any)
    expect(diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([])
    const outcome = await compileWithRealTypst(source)
    expect(outcome.hasError, JSON.stringify(outcome.diagnostics)).toBe(false)
    expect(pdfHasMagic(outcome.pdf)).toBe(true)
  })

  it.each(edgeCases.map((node) => [node.id, node] as const))(
    "compiles edge case %s independently",
    async (_name, node) => {
      const { source } = plateToTypst([node] as any)
      const outcome = await compileWithRealTypst(source)
      expect(outcome.hasError, JSON.stringify(outcome.diagnostics)).toBe(false)
      expect(pdfHasMagic(outcome.pdf)).toBe(true)
    },
  )

  it.each(contractFixtures.map((node) => [node.id, node] as const))(
    "compiles every declared contract type independently: %s",
    async (_name, node) => {
      const { source } = plateToTypst([node] as any)
      const outcome = await compileWithRealTypst(source)
      expect(outcome.hasError, JSON.stringify(outcome.diagnostics)).toBe(false)
      expect(pdfHasMagic(outcome.pdf)).toBe(true)
    },
  )
})

it("compiles ragged rows with rowspans at their original coordinates", async () => {
  const cell = (text: string, extra = {}) => ({ type: "td", ...extra, children: [{ type: "p", children: [{ text }] }] })
  const { source } = plateToTypst([{ id: "table", type: "table", children: [
    { type: "tr", children: [cell("A", { rowSpan: 2 }), cell("B")] },
    { type: "tr", children: [cell("C")] },
    { type: "tr", children: [cell("D")] },
    { type: "tr", children: [cell("E"), cell("F")] },
  ] }] as any)
  const outcome = await compileWithRealTypst(source)
  expect(outcome.hasError, JSON.stringify(outcome.diagnostics)).toBe(false)
  expect(pdfHasMagic(outcome.pdf)).toBe(true)
}, 120_000)

it('B06/B16/B17/B22/B27/B31–B33/B50: repaired audit fixtures compile with the real Typst engine', async () => {
  const p = (text = '') => ({ type: 'p', children: [{ text }] })
  const value = [
    { id: 'tagged', type: 'equation', texExpression: String.raw`\begin{aligned}x&=1\\y&=2\end{aligned}\tag{QA}`, caption: 'Tagged equation', children: [{ text: '' }] },
    { id: 'refs', type: 'p', children: [{ type: 'footnoteReference', identifier: '1', children: [{ text: '' }] }, { text: ' and ' }, { type: 'footnoteReference', identifier: '1', children: [{ text: '' }] }] },
    { id: 'def', type: 'footnoteDefinition', identifier: '1', children: [p('Shared note')] },
    { id: 'table', type: 'table', colSizes: [undefined, undefined, 474], children: [
      { type: 'tr', size: 195, children: [{ type: 'td', colspan: 2, rowspan: 2, background: 'rgba(0, 128, 255, 0.5)', borders: { top: { size: 3, color: 'red' } }, children: [p()] }, { type: 'td', children: [p('Third')] }] },
      { type: 'tr', children: [{ type: 'td', borders: { top: { size: 0 }, right: { size: 0 }, bottom: { size: 0 }, left: { size: 0 } }, children: [p('No borders')] }] },
    ] },
  ]
  const { source } = plateToTypst(value as any)
  const outcome = await compileWithRealTypst(source)
  expect(outcome.hasError, JSON.stringify(outcome.diagnostics)).toBe(false)
  expect(pdfHasMagic(outcome.pdf)).toBe(true)
}, 120_000)

it('B12: a tall portrait compiles within a single printable page', async () => {
  const { readFile } = await import('node:fs/promises')
  const data = new Uint8Array(await readFile(`${process.cwd()}/docs/editor-browser-audit/evidence/fixtures/portrait.png`))
  const { source } = plateToTypst([{ id: 'portrait', type: 'img', children: [{ text: '' }] }], { assets: new Map([['portrait', { id: 'portrait', ext: 'png' }]]) })
  const outcome = await compileWithRealTypst(source, [{ path: '/images/portrait.png', data }])
  expect(outcome.hasError, JSON.stringify(outcome.diagnostics)).toBe(false)
  expect(pdfHasMagic(outcome.pdf)).toBe(true)
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const pdf = await getDocument({ data: new Uint8Array(outcome.pdf!), useSystemFonts: true, disableFontFace: true }).promise
  expect(pdf.numPages).toBe(1)
  await pdf.destroy()
}, 120_000)

it('B73/B74: extreme charts and nested syntax compile without losing source text', async () => {
  const { source } = plateToTypst([
    { id: 'extreme', type: 'barchart', labels: ['Max', 'Min'], datasets: [{ data: [1.7e308, -1.7e308] }], children: [{ text: '' }] },
    { id: 'nested-code', type: 'code_block', lang: 'js', children: [{ type: 'code_line', children: [{ type: 'code_syntax', children: [{ text: 'const' }] }, { text: ' sample = 42;' }] }] },
  ] as any)
  expect(source).not.toMatch(/NaN|Infinity/)
  const outcome = await compileWithRealTypst(source)
  expect(outcome.hasError, JSON.stringify(outcome.diagnostics)).toBe(false)
  expect(pdfHasMagic(outcome.pdf)).toBe(true)
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const pdf = await getDocument({ data: new Uint8Array(outcome.pdf!), useSystemFonts: true, disableFontFace: true }).promise
  const texts: string[] = []
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i)
    const content = await page.getTextContent()
    texts.push(...content.items.map(item => 'str' in item ? item.str : ''))
  }
  expect(texts.join(' ')).toContain('const')
  expect(texts.join(' ')).not.toMatch(/NaN|Infinity/)
  await pdf.destroy()
}, 120_000)
