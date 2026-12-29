// Run against the packaged CLI with UNDERLEAF_CLI=... bun scripts/check-briefs.ts.
// These are rendering regressions, not agent timings. The briefs already exist.
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { getDefaultEnvironment, StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import assert from "node:assert/strict"
import triage from "./performance/fixtures/triage.json"

const cwd = mkdtempSync(join(tmpdir(), "underleaf-briefs-"))
const client = new Client({ name: "brief-regression", version: "1" })
const command = resolve(process.env.UNDERLEAF_CLI ?? "target/release/underleaf")
const env = getDefaultEnvironment()
for (const key of ["UNDERLEAF_APP", "UNDERLEAF_ENGINE", "UNDERLEAF_PAGES", "TMPDIR"]) {
  if (process.env[key]) env[key] = process.env[key]!
}
const examples = [
  ["decision-memo", "Support", "Review the pilot", "Requests", "Escalations"],
  ["report", "Research", "Field observations", "Observations", "Exceptions"],
  ["proposal", "Operations", "Extend the trial", "Applications", "Withdrawals"],
  ["technical", "Engineering", "Queue performance", "Jobs", "Retries"],
  ["lesson", "Statistics", "Compare two rates", "Trials", "Failures"],
]
let firstPass = 0
let count = 0
async function check(brief: Record<string, unknown>, expectFit = true) {
  const name = `example-${++count}`
  const reply = await client.callTool({
    name: "underleaf_document",
    arguments: { action: "create", fileName: `${name}.underleaf`, outputPath: `${name}.pdf`, open: false, brief },
  }, undefined, { timeout: 120_000 })
  assert(!reply.isError, JSON.stringify(reply.content))
  const result = reply.structuredContent as {
    pdf: { pageCount: number; problems: unknown[] }
    layout: { measured: boolean; targetMet: boolean; trials: number; pageCount: number; issues: unknown[] }
    diagnostics: unknown[]
  }
  assert(result?.layout?.measured && result.pdf, JSON.stringify(reply.content))
  const { layout, pdf } = result
  assert.equal(layout.targetMet, expectFit, JSON.stringify(layout))
  assert.equal(pdf.pageCount, layout.pageCount)
  if (expectFit) {
    assert.deepEqual(pdf.problems, [])
    assert.deepEqual(result.diagnostics, [])
    assert.deepEqual(layout.issues, [])
    if (layout.trials === 1) firstPass++
  }
  const file = await getDocument({ data: new Uint8Array(readFileSync(join(cwd, `${name}.pdf`))) }).promise
  try {
    assert.equal(file.numPages, pdf.pageCount)
    const page = await file.getPage(1)
    const content = await page.getTextContent()
    const text = content.items.map(item => "str" in item ? item.str : "").join("").replace(/\s/g, "")
    assert(text.includes(String(brief.title).replace(/\s/g, "")), text)
    if (brief.metrics) assert(text.includes("18%"), text)
  } finally {
    await file.destroy()
  }
  console.log(name, brief.intent, layout.trials, "layout trial(s),", pdf.pageCount, "page(s)")
}

try {
  await client.connect(new StdioClientTransport({ command, args: ["mcp", "serve"], cwd, env }))
  for (const [intent, audience, title, total, events] of examples) {
    const base = { title, intent, audience, pages: 1, summary: `The number of ${total.toLowerCase()} rose by 25% while the rate of ${events.toLowerCase()} fell seven percentage points.` }
    const metrics = [{ value: "18%", label: `${events} in May` }, { value: "1,000", label: `${total} in May` }]
    const chart = { title: `${events} (%)`, labels: ["April", "May"], values: [25, 18] }
    const comparison = { title: "Monthly totals", headers: ["Month", total, events], rows: [["April", "800", "200"], ["May", "1,000", "180"]] }
    const sections = [{ heading: "Method", text: `Divide ${events.toLowerCase()} by ${total.toLowerCase()} for each month.` },
      { heading: "Limitation", text: "The groups may have changed. Compare similar groups before attributing a cause." }]
    await check({ ...base, metrics, sections })
    await check({ ...base, comparison, chart, sections })
    await check({ ...base, chart: { ...chart, labels: ["January", "February", "March", "April", "May"], values: [24, 23, 25, 25, 18] }, metrics })
    await check(intent === "decision-memo" ? triage : { ...base, metrics, comparison, chart, sections, highlight: "At the April rate, the May count would have been 250 instead of 180." })
  }
  console.log(`${firstPass}/${count} fit the first measured layout.`)
  // Reproduce the model's wide comparison, with four metrics and a takeaway.
  await check({
    ...triage, metrics: [...triage.metrics, { value: "25%", label: "Volume growth" }],
    comparison: {
      title: "Observed results", headers: ["Month", "Requests", "Escalations", "Escalation rate", "Avg. handling"],
      rows: [["April", "800", "200", "25%", "12 min"], ["May", "1,000", "180", "18%", "9 min"]],
    },
    chart: { title: "Escalation rate", yAxisLabel: "%", labels: ["April · baseline", "May · pilot"], values: [25, 18] },
    highlight: "At April’s escalation rate, May would have seen 250 escalations. The team recorded 180, or 70 fewer.",
  })
  // A page limit never authorizes deleting material to manufacture a pass.
  await check({ title: "Overflow", pages: 1, sections: Array.from({ length: 18 }, (_, i) => ({
    heading: `Section ${i + 1}`, text: "A complete discussion of the observation and its limitations. ".repeat(6),
  })) }, false)
} finally {
  await client.close()
  rmSync(cwd, { recursive: true, force: true })
}
