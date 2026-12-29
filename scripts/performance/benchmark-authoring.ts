// cargo build --release -p underleaf-mcp && bun run perf:authoring
// Requires pdflatex. Measures local commands, excluding agent generation and source writes.
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport, getDefaultEnvironment } from "@modelcontextprotocol/sdk/client/stdio.js"
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs"

const cli = resolve(process.env.UNDERLEAF_CLI ?? "target/release/underleaf")
const cwd = mkdtempSync(join(tmpdir(), "underleaf-perf-"))
const samples = new Map<string, number[]>()
const client = new Client({ name: "underleaf-perf", version: "1" })

function measure(label: string, start: number, record: boolean) {
  if (!record) return
  const times = samples.get(label) ?? []
  times.push(performance.now() - start)
  samples.set(label, times)
}

function run(label: string, cmd: string[], record: boolean) {
  const start = performance.now()
  const result = spawnSync(cmd[0], cmd.slice(1), { cwd, timeout: 60_000 })
  measure(label, start, record)
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`${cmd.join(" ")}: ${result.stderr}\n${result.stdout}`)
}

async function mcp(action: "document_check" | "export_pdf", record: boolean) {
  const exporting = action === "export_pdf"
  const start = performance.now()
  const response = await client.callTool({
    name: exporting ? "underleaf_document" : "underleaf_read",
    arguments: {
      action, target: { kind: "local", path: "paper.underleaf" },
      ...(exporting ? { outputPath: "server.pdf" } : {}),
    },
  })
  measure(`MCP ${action}`, start, record)
  const content = response.structuredContent as Record<string, unknown> | undefined
  const issues = content?.[exporting ? "problems" : "diagnostics"]
  if (response.isError || !Array.isArray(issues) || issues.some(issue => issue.severity === "error")) {
    throw new Error(JSON.stringify(response.content))
  }
}

async function verify(file: string, markers: string[]) {
  const pdf = await getDocument({ data: new Uint8Array(readFileSync(join(cwd, file))), useSystemFonts: true }).promise
  try {
    let text = ""
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i)
      const { items } = await page.getTextContent()
      text += items.map(item => "str" in item ? item.str : "").join("")
    }
    const compact = text.replace(/\s/g, "")
    for (const marker of markers) {
      if (!compact.includes(marker)) throw new Error(`${file} missing ${marker}`)
    }
    return pdf.numPages
  } finally {
    await pdf.destroy()
  }
}

try {
  const env = getDefaultEnvironment()
  for (const key of ["UNDERLEAF_APP", "UNDERLEAF_ENGINE", "UNDERLEAF_PAGES", "TMPDIR"]) {
    if (process.env[key]) env[key] = process.env[key]!
  }
  await client.connect(new StdioClientTransport({ command: cli, args: ["mcp", "serve"], cwd, env }))
  for (const count of [3, 40]) {
    samples.clear()
    let pages
    // Warm filesystem caches once. Change the text every run to catch stale PDFs.
    for (let round = 0; round <= 5; round++) {
      const markers = Array.from({ length: count }, (_, i) => `Sample${round}X${i + 100}`)
      const source = (tex: boolean) => markers.map((marker, i) => {
        const heading = tex ? `\\section*{Trial ${i + 1}}` : `# Trial ${i + 1}`
        return `${heading}\n\n${marker}. We recorded the temperature at one minute intervals and compared the mean with the baseline. The sample size was $n = ${20 + i}$.\n\n$$\n\\bar{x} = \\frac{1}{n}\\sum_{i=1}^{n} x_i\n$$`
      }).join("\n\n")
      writeFileSync(join(cwd, "paper.md"), source(false))
      writeFileSync(join(cwd, "paper.tex"), `\\documentclass{article}\n\\begin{document}\n${source(true)}\n\\end{document}\n`)
      const record = round > 0
      run("Underleaf build (no PDF)", [cli, "build", "paper.md"], record)
      run("Underleaf check", [cli, "check", "paper.underleaf"], record)
      run("Underleaf build + PDF", [cli, "build", "paper.md", "--pdf", "app.pdf"], record)
      await mcp("document_check", record)
      await mcp("export_pdf", record)
      run("pdfLaTeX (one pass)", ["pdflatex", "-halt-on-error", "-interaction=nonstopmode", "paper.tex"], record)
      pages = [await verify("app.pdf", markers), await verify("paper.pdf", markers)]
      if (await verify("server.pdf", markers) !== pages[0]) throw new Error("CLI and MCP page counts differ")
    }
    console.log(`${count} sections; pages (Underleaf, pdfLaTeX): ${pages}`)
    console.table(Array.from(samples, ([command, times]) => {
      const ms = times.sort((a, b) => a - b).map(Math.round)
      return { command, minMs: ms[0], medianMs: ms[2], maxMs: ms[4] }
    }))
  }
} finally {
  await client.close()
  rmSync(cwd, { recursive: true, force: true })
}
