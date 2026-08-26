import { afterAll, describe, expect, it } from "vitest"
import { compileWithRealTypst, pdfHasMagic, stopWasmServer, TINY_PNG } from "@/test/typst-wasm-server"
import { goldenDocumentValue } from "../golden-document"
import { plateToTypst } from "./serialize-document"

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
    children: [{ text: "" }],
  },
]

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
})
