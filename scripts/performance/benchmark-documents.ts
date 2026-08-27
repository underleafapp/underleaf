import { plateToTypst } from "../../src/editor/export/typst/serialize-document"
import type { Value } from "platejs"

const SIZES = [10, 100, 500]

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
  const started = performance.now()
  const result = plateToTypst(value, { title: `${size}-block benchmark` })
  const elapsedMs = performance.now() - started
  console.log(JSON.stringify({
    blocks: size,
    sourceBytes: new TextEncoder().encode(result.source).byteLength,
    sourceMapEntries: result.sourceMap.length,
    serializeMs: Number(elapsedMs.toFixed(2)),
  }))
}
