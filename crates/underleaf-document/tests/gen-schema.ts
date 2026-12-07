// Records the first Zod issue for block-data inputs:  bun crates/underleaf-document/tests/gen-schema.ts
import { writeFileSync } from "node:fs"
import { BARCHART_NODE_DATA_SCHEMA, PLOT_NODE_DATA_SCHEMA } from "../../../packages/document-core/src/schema"
import { ENTRY_NODE_DATA_SCHEMA } from "../../../packages/document-core/src/entry"

const schemas = { chart: BARCHART_NODE_DATA_SCHEMA, plot: PLOT_NODE_DATA_SCHEMA, entry: ENTRY_NODE_DATA_SCHEMA } as const
const big = (n: number) => "x".repeat(n)
const cases: Array<{ schema: keyof typeof schemas; value: unknown }> = [
  { schema: "chart", value: { labels: ["a"], datasets: [{ data: [1] }] } },
  { schema: "chart", value: { labels: ["a"], datasets: [{ label: "s", data: [1, 2], color: "red" }], chartType: "line", extra: 1 } },
  { schema: "chart", value: { datasets: [] } },
  { schema: "chart", value: { labels: [], datasets: [{ data: "no" }] } },
  { schema: "chart", value: { labels: [1], datasets: [] } },
  { schema: "chart", value: { labels: [], datasets: [], chartType: "radar" } },
  { schema: "chart", value: { labels: [], datasets: [{ data: [1], points: [[1, 2], { x: 1, y: 2 }] }], chartType: "scatter" } },
  { schema: "chart", value: { labels: [], datasets: [{ data: [1], points: [[1]] }] } },
  { schema: "chart", value: { labels: [], datasets: [{ data: [null] }] } },
  { schema: "chart", value: { labels: [], datasets: [], title: 5 } },
  { schema: "chart", value: { labels: [], datasets: [{ data: [1], colors: [1] }] } },
  { schema: "plot", value: { functions: [{ expression: "x^2" }] } },
  { schema: "plot", value: { functions: [{ expression: 4 }] } },
  { schema: "plot", value: { functions: [{ expression: big(501) }] } },
  { schema: "plot", value: {} },
  { schema: "plot", value: { functions: [], xMin: "a" } },
  { schema: "plot", value: { functions: [], title: null } },
  { schema: "entry", value: { kind: "problem", question: "q" } },
  { schema: "entry", value: {} },
  { schema: "entry", value: { kind: "poem" } },
  { schema: "entry", value: { kind: "stats", figures: [{ value: "1", label: "a", extra: 1 }] } },
  { schema: "entry", value: { kind: "stats", figures: [{ value: 1 }] } },
  { schema: "entry", value: { kind: "stats", figures: new Array(13).fill({}) } },
  { schema: "entry", value: { kind: "memo", to: big(501) } },
  { schema: "entry", value: { kind: "memo", from: big(2001) } },
  { schema: "entry", value: { kind: "signature", dateLine: "yes" } },
  { schema: "entry", value: { kind: "signature", signers: [{ name: "A", image: "http://x" }] } },
  { schema: "entry", value: { kind: "signature", signers: [{ name: "A", image: "data:image/png;base64,AAAA" }] } },
  { schema: "entry", value: { kind: "resume", sections: [{ title: "Edu", entries: [{ title: "U", bullets: ["a"] }], lines: [{ label: "L", value: "v" }] }] } },
  { schema: "entry", value: { kind: "resume", sections: [{ entries: [{ nope: 1 }] }] } },
  { schema: "entry", value: { kind: "resume", sections: [{ bogus: 1, other: 2 }] } },
  { schema: "entry", value: { kind: "resume", links: [{ label: "a", url: "u" }, { url: "u" }] } },
  { schema: "entry", value: { kind: "invoice", items: [{ description: "d", quantity: "1", price: "2" }], currency: "$$$$$$$$$" } },
  { schema: "entry", value: { kind: "invoice", taxRate: 10 } },
  { schema: "entry", value: { kind: "problem", variant: big(41) } },
  { schema: "entry", value: { kind: "problem", unknownField: true } },
]
const out = cases.map((c) => {
  const r = (schemas[c.schema] as { safeParse: (v: unknown) => { success: boolean; error?: { issues: Array<{ path: Array<string | number>; message: string }> } } }).safeParse(c.value)
  const issue = r.success ? null : { path: r.error!.issues[0]!.path.map(String), message: r.error!.issues[0]!.message }
  return { ...c, issue }
})
writeFileSync(new URL("schema.json", import.meta.url), `${JSON.stringify(out, null, 1)}\n`)
console.log(`${out.length} cases`)
