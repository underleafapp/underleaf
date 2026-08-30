import { plateToTypst } from "../../src/editor/export/typst/serialize-document"
import { CONTENT_SCHEMA } from "../../src/editor/document/schema"
import type { Value } from "platejs"

// Keep these fixtures valid against the actual V2 persistence boundary. This
// benchmark is a release signal for the hot save/preview path, not a loose
// serializer microbenchmark.
const SIZES = [100, 1_000, 5_000, 10_000]

function makeDocument(blockCount: number): Value {
  const blocks: Array<Record<string, unknown>> = []
  for (let index = 0; index < blockCount; index += 1) {
    const id = `benchmark-${index}`
    if (index % 31 === 0) {
      blocks.push({
        id,
        type: "drawing",
        strokes: [{ id: index, pen: "solid", color: "#111827", size: 2, opacity: 1, points: [[0, 0], [10, 10]] }],
        children: [{ text: "" }],
      })
    } else if (index % 23 === 0) {
      blocks.push({ id, type: "mermaid", source: "graph TD; A-->B", children: [{ text: "" }] })
    } else if (index % 19 === 0) {
      blocks.push({
        id,
        type: "barchart",
        labels: ["A", "B", "C"],
        datasets: [{ label: "Series", data: [1, 2, 3] }],
        children: [{ text: "" }],
      })
    } else if (index % 17 === 0) {
      blocks.push({ id, type: "equation", texExpression: "E = mc^2", children: [{ text: "" }] })
    } else if (index % 11 === 0) {
      blocks.push({ id, type: "h2", children: [{ text: `Benchmark heading ${index}` }] })
    } else {
      blocks.push({
        id,
        type: "p",
        children: [{ text: `Benchmark block ${index}: ${"lorem ipsum ".repeat(8)}` }],
      })
    }
  }
  return blocks as Value
}
for (const size of SIZES) {
  const value = makeDocument(size)
  const validationStarted = performance.now()
  const validation = CONTENT_SCHEMA.safeParse(value)
  const validationMs = performance.now() - validationStarted
  if (!validation.success) {
    throw new Error(`Benchmark fixture with ${size} blocks is not a valid V2 document: ${validation.error.issues[0]?.message ?? "unknown validation error"}`)
  }

  const encodingStarted = performance.now()
  const encoded = JSON.stringify(value)
  const autosaveEncodingMs = performance.now() - encodingStarted

  const started = performance.now()
  const result = plateToTypst(value, { title: `${size}-block benchmark` })
  const typstPreparationMs = performance.now() - started
  console.log(JSON.stringify({
    blocks: size,
    valid: validation.success,
    jsonBytes: new TextEncoder().encode(encoded).byteLength,
    sourceBytes: new TextEncoder().encode(result.source).byteLength,
    sourceMapEntries: result.sourceMap.length,
    validationMs: Number(validationMs.toFixed(2)),
    autosaveEncodingMs: Number(autosaveEncodingMs.toFixed(2)),
    typstPreparationMs: Number(typstPreparationMs.toFixed(2)),
  }))
}
