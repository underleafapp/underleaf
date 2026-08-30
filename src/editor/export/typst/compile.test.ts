import { afterAll, describe, expect, it } from "vitest"
import { compileWithRealTypst, pdfHasMagic, stopWasmServer, TINY_PNG } from "@/test/typst-wasm-server"
import { goldenDocumentValue } from "../golden-document"
import { plateToTypst } from "./serialize-document"
import { TYPST_BLOCK_TYPES } from "./contract"

afterAll(() => stopWasmServer())

const TINY_SVG = new TextEncoder().encode(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="white"/></svg>',
)

const compileCases = [
  ...goldenDocumentValue
    .filter((node) => !["img", "mermaid", "drawing"].includes(node.type as string))
    .concat([
      { id: "compile-paragraph", type: "paragraph", children: [{ text: "Paragraph alias" }] },
      { id: "compile-h3", type: "h3", children: [{ text: "Heading 3" }] },
      { id: "compile-h4", type: "h4", children: [{ text: "Heading 4" }] },
      { id: "compile-h5", type: "h5", children: [{ text: "Heading 5" }] },
      { id: "compile-h6", type: "h6", children: [{ text: "Heading 6" }] },
      { id: "compile-page-break", type: "page_break", children: [{ text: "" }] },
      { id: "compile-chart", type: "chart", labels: ["A"], datasets: [{ label: "Series", data: [1] }], children: [{ text: "" }] },
      {
        id: "compile-mermaid",
        type: "mermaid",
        _imageId: "compile-mermaid",
        _ext: "svg",
        children: [{ text: "" }],
      },
      {
        id: "compile-image-alias",
        type: "image",
        _imageId: "compile-image-alias",
        _ext: "png",
        children: [{ text: "" }],
      },
      {
        id: "compile-drawing",
        type: "drawing",
        _imageId: "compile-drawing",
        _ext: "png",
        children: [{ text: "" }],
      },
    ] as any),
  {
    id: "compile-image",
    type: "img",
    _imageId: "compile-image",
    _ext: "png",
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
    type: "chart",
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
  if (type === "blockquote" || type === "problem") fixture.children = [{ type: "p", children: [{ text: "Nested" }] }]
  if (type === "chart" || type === "barchart") {
    fixture.labels = ["A"]
    fixture.datasets = [{ label: "Series", data: [1] }]
  }
  if (type === "equation" || type === "inline_equation") fixture.texExpression = "x^2"
  if (type === "footnoteReference" || type === "footnote_reference" || type === "footnote") fixture.identifier = "missing"
  if (type === "img" || type === "image") {
    fixture._imageId = fixture.id
    fixture._ext = "png"
  }
  if (type === "mermaid") {
    fixture._imageId = fixture.id
    fixture._ext = "svg"
  }
  if (type === "drawing") {
    fixture._imageId = fixture.id
    fixture._ext = "png"
  }
  return fixture
})

describe("Plate to Typst compilation", { timeout: 120_000 }, () => {
  it("compiles the complete block matrix together", async () => {
    const { source } = plateToTypst(compileCases as any)
    const outcome = await compileWithRealTypst(source, [
      { path: "/images/compile-image.png", data: TINY_PNG },
      { path: "/images/compile-image-alias.png", data: TINY_PNG },
      { path: "/images/compile-mermaid.svg", data: TINY_SVG },
      { path: "/images/compile-drawing.png", data: TINY_PNG },
    ])

    expect(outcome.hasError, JSON.stringify(outcome.diagnostics)).toBe(false)
    expect(pdfHasMagic(outcome.pdf)).toBe(true)
  })

  it.each(compileCases.map((node) => [node.id ?? node.type, node] as const))(
    "compiles %s",
    async (_name, node) => {
      const { source } = plateToTypst([node] as any)
      const outcome = await compileWithRealTypst(
        source,
        ["img", "mermaid", "drawing"].includes(node.type as string)
          ? [{
              path: `/images/${node.id}.${node._ext}`,
              data: node.type === "mermaid" ? TINY_SVG : TINY_PNG,
            }]
          : undefined,
      )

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
      const type = node.type as string
      const media = ["img", "image", "mermaid", "drawing"].includes(type)
        ? [{ path: `/images/${node.id}.${node._ext}`, data: type === "mermaid" ? TINY_SVG : TINY_PNG }]
        : undefined
      const outcome = await compileWithRealTypst(source, media)
      expect(outcome.hasError, JSON.stringify(outcome.diagnostics)).toBe(false)
      expect(pdfHasMagic(outcome.pdf)).toBe(true)
    },
  )
})
