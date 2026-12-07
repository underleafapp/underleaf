// bun crates/underleaf-typst/tests/gen-structure.ts
// Documents of headings under every numbering pattern, with the numbers and table-of-contents entries
// the editor computes. structure.rs lays each one out with Typst and reads the same numbers off the pages.
import { writeFileSync } from "node:fs"
import { computeReferenceNumbering } from "../../../packages/document-core/src/numbering"
import { tocEntries, tocMaxLevel, tocVisible } from "../../../packages/document-export/src/print/toc"

const TITLES = ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf", "Hotel", "India", "Juliet", "Kilo", "Lima", "Mike", "November", "Oscar", "Papa", "Quebec", "Romeo", "Sierra", "Tango"]
let counter = 0
const next = () => TITLES[counter++ % TITLES.length]!
const para = (id: string) => ({ id, type: "p", children: [{ text: "Some body text that fills the line." }] })
const h = (level: number) => {
  const title = next()
  return { id: `h-${title}`, type: `h${level}`, children: [{ text: title }] }
}
const toc = (extra: Record<string, unknown> = {}) => ({ id: "toc", type: "toc", children: [{ text: "" }], ...extra })
const flow = (levels: number[]) => levels.flatMap((level) => [h(level), para(`p${counter}`)])

const sequences: Record<string, number[]> = {
  plain: [1, 2, 2, 3, 1, 2, 3, 3, 1],
  skipH1ToH3: [1, 3, 3, 2, 1, 3],
  startsAtH2: [2, 3, 2, 1, 2],
  startsAtH3: [3, 3, 2, 1],
  deep: [1, 2, 3, 4, 5, 6, 2, 1],
  onlyH1: [1, 1, 1, 1],
  onlyH2: [2, 2, 2],
  descendingOnly: [3, 2, 1, 3],
  manyH1: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
}

type Case = { name: string; pattern: string | null; options: Record<string, unknown>; content: unknown[] }
const cases: Case[] = []
const patterns: (string | null)[] = [null, "1", "1.1", "1.1.1", "I", "I.1", "a", "a.1"]
for (const pattern of patterns) {
  for (const [name, levels] of Object.entries(sequences)) {
    counter = 0
    cases.push({ name, pattern, options: {}, content: [toc(), ...flow(levels)] })
  }
  counter = 0
  cases.push({ name: "tocAtEnd", pattern, options: {}, content: [...flow([1, 2, 2, 1, 3]), toc()] })
  counter = 0
  cases.push({ name: "chapterBreaks", pattern, options: { chapterBreaks: true }, content: [toc(), ...flow([1, 2, 1, 2, 3, 1])] })
  counter = 0
  cases.push({ name: "twoColumns", pattern, options: { columns: 2 }, content: [toc(), ...flow([1, 2, 2, 1, 2])] })
  // Headings inside columns stay sections; a table or callout heading is not one.
  counter = 0
  const a = h(1)
  const inCols = {
    id: "cols",
    type: "column_group",
    children: [
      { id: "c1", type: "column", width: "50%", children: [h(2), para("x1")] },
      { id: "c2", type: "column", width: "50%", children: [h(2), para("x2")] },
    ],
  }
  cases.push({ name: "inColumns", pattern, options: {}, content: [toc(), a, inCols, h(1), h(2)] })
  counter = 0
  const b = h(1)
  const callout = { id: "co", type: "callout", variant: "tip", children: [{ id: "cot", type: "h2", children: [{ text: "Inside callout" }] }, para("cp")] }
  const cell = { id: "tb", type: "table", children: [{ type: "tr", children: [{ type: "td", children: [{ id: "tbh", type: "h2", children: [{ text: "Inside table" }] }] }] }] }
  cases.push({ name: "calloutAndTable", pattern, options: {}, content: [toc(), b, callout, cell, h(2), h(1)] })
}

// A cover page shifts the physical pages; the contents must show the numbers the footers do.
for (const pattern of [null, "1.1"]) {
  for (const options of [{ coverPage: { enabled: true, title: "Cover" } }, { coverPage: { enabled: true, title: "Cover" }, pageNumberOffset: 4 }, { pageNumberOffset: 6 }]) {
    counter = 0
    const body = flow([1, 2, 1, 2, 1])
    const filler = Array.from({ length: 40 }, (_, i) => para(`f${i}`))
    cases.push({ name: `pages ${JSON.stringify(options)}`, pattern, options, content: [toc(), ...body.slice(0, 4), { id: "pb", type: "pagebreak", children: [{ text: "" }] }, ...body.slice(4), ...filler, h(1), ...filler, h(2)] })
  }
}
// Every style, at each depth.
for (const style of ["classic", "minimal", "compact", "plain"]) {
  for (const depth of [undefined, 1, 4]) {
    counter = 0
    cases.push({ name: `style ${style} depth ${depth ?? "default"}`, pattern: "1.1", options: {}, content: [toc({ style, depth }), ...flow([1, 2, 3, 4, 2, 1, 3])] })
  }
}

const out = cases.map((c) => {
  const publishing: Record<string, unknown> = { ...c.options }
  if (c.pattern) publishing.headingNumbering = c.pattern
  const document = { title: "Matrix", variables: [], publishing, content: c.content }
  const numbering = computeReferenceNumbering(c.content, { headingNumbering: c.pattern ?? undefined })
  const tocNode = c.content.find((n) => (n as { type?: string }).type === "toc") as Record<string, unknown> | undefined
  const entries = tocVisible(tocEntries(c.content, numbering), tocNode ? tocMaxLevel(tocNode) : 3)
  return { name: `${c.pattern ?? "none"} ${c.name}`, document, toc: entries.map((e) => ({ id: e.id, level: e.level, number: e.number ?? null, title: e.title })), pages: !String(c.name).startsWith("style plain") }
})
writeFileSync(new URL("structure.json", import.meta.url), `${JSON.stringify(out)}\n`)
console.log(out.length)
