import { plateToTypst } from "../../src/editor/export/typst/serialize-document"
import { CONTENT_SCHEMA } from "../../src/editor/document/schema"
import type { Value } from "platejs"

const SIZES = [100, 500, 1_000]

function makeDocument(blockCount: number): Value {
  const blocks: Array<Record<string, unknown>> = []
  for (let index = 0; index < blockCount; index += 1) {
    blocks.push({
      id: `benchmark-${index}`,
      type: index % 11 === 0 ? "h2" : index % 17 === 0 ? "math" : "p",
      children: [{ text: `Benchmark block ${index}: ${"lorem ipsum ".repeat(8)}` }],
      ...(index % 23 === 0 ? { source: "graph TD; A-->B" } : {}),
      ...(index % 29 === 0 ? { url: "https://example.com/image.png", alt: "benchmark" } : {}),
      ...(index % 31 === 0 ? { strokes: [{ points: [{ x: 0, y: 0 }, { x: 10, y: 10 }] }] } : {}),
    })
  }
  return blocks as Value
}
for (const size of SIZES) {
  const value = makeDocument(size)
  const validationStarted = performance.now()
  const validation = CONTENT_SCHEMA.safeParse(value)
  const validationMs = performance.now() - validationStarted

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
