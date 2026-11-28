// Exercise a single-file executable from `bun run build:cli-binary` end to end:
//
//   node scripts/smoke-cli-binary.mjs [dist-cli-binary/underleaf]
//
// It runs in a disposable project, home and cache, so the first-run extraction
// of fonts and native libraries is covered too. Each step uses a different
// worker role of the executable (job, compiler, import threads, OCR, sharp).
import { execFile, spawn } from "node:child_process"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"
import { Document, HeadingLevel, Packer, Paragraph } from "docx"

const run = promisify(execFile)
const root = path.resolve(fileURLToPath(new URL("..", import.meta.url)))
const binary = path.resolve(process.argv[2] ?? path.join(root, "dist-cli-binary", process.platform === "win32" ? "underleaf.exe" : "underleaf"))
const scratch = await mkdtemp(path.join(tmpdir(), "underleaf-binary-smoke-"))
const project = path.join(scratch, "project")
const env = {
  PATH: process.env.PATH,
  HOME: path.join(scratch, "home"),
  USERPROFILE: path.join(scratch, "home"),
  UNDERLEAF_CACHE_DIR: path.join(scratch, "cache"),
  XDG_CONFIG_HOME: path.join(scratch, "config"),
  LOCALAPPDATA: path.join(scratch, "local"),
  APPDATA: path.join(scratch, "roaming"),
}

async function cli(...args) {
  const { stdout } = await run(binary, [...args, "--root", project, "--json"], { cwd: project, env, maxBuffer: 50_000_000 })
  return JSON.parse(stdout)
}

function check(condition, message) {
  if (!condition) throw new Error(message)
}

async function waitForJob(jobId) {
  for (let attempt = 0; attempt < 240; attempt += 1) {
    const job = await cli("jobs", "status", "--job-id", jobId)
    if (job.status !== "queued" && job.status !== "running") return job
    await new Promise(resolve => setTimeout(resolve, 500))
  }
  throw new Error(`Job ${jobId} did not finish.`)
}

const evidence = []
try {
  await mkdir(project, { recursive: true })
  await mkdir(env.HOME, { recursive: true })
  const created = await cli("documents", "create", "--title", "Smoke")
  const target = `file:${created.target.path}`
  const read = await cli("document", "read", "--target", target)
  await writeFile(path.join(project, "section.md"), "## Results\n\nAccuracy rose to $x^2$.\n")
  const written = await cli("document", "write", "--target", target, "--markdown", "section.md", "--file-digest", read.fileDigest, "--operation-id", "smoke-write")
  check(written.ok === true, "document write failed")
  evidence.push("edit")

  const pdf = await cli("render", "--target", target, "--format", "pdf", "--out", "smoke.pdf")
  check(pdf.job.status === "succeeded", `PDF render failed: ${JSON.stringify(pdf.job.diagnostics)}`)
  check((await readFile(path.join(project, "smoke.pdf"))).subarray(0, 5).toString() === "%PDF-", "the PDF has no PDF signature")
  evidence.push("pdf")

  const png = await cli("render", "--target", target, "--format", "png", "--pages", "1", "--out", "smoke.png")
  check(png.job.status === "succeeded", `PNG render failed: ${JSON.stringify(png.job.diagnostics)}`)
  check((await readFile(path.join(project, "smoke.png"))).subarray(1, 4).toString() === "PNG", "the PNG has no PNG signature")
  evidence.push("png")

  await writeFile(path.join(project, "page.html"), "<h1>Title</h1><p>Body <b>bold</b></p>")
  const docx = new Document({ sections: [{ children: [new Paragraph({ text: "Heading", heading: HeadingLevel.HEADING_1 }), new Paragraph("Body")] }] })
  await writeFile(path.join(project, "notes.docx"), await Packer.toBuffer(docx))
  for (const source of ["page.html", "notes.docx", "smoke.png", "smoke.pdf"]) {
    const started = await cli("import", "start", "--source", path.join(project, source), "--create-path", path.join(project, `${source}.underleaf`))
    const job = await waitForJob(started.jobId)
    check(job.status === "succeeded", `${source} import failed: ${JSON.stringify(job.diagnostics)}`)
    evidence.push(`import:${path.extname(source).slice(1)}`)
  }

  const tools = await new Promise((resolve, reject) => {
    const child = spawn(binary, ["mcp", "serve", "--root", project], { cwd: project, env, stdio: ["pipe", "pipe", "ignore"] })
    let output = ""
    const timer = setTimeout(() => { child.kill(); reject(new Error("MCP serve did not answer tools/list.")) }, 30_000)
    child.stdout.on("data", chunk => {
      output += chunk
      for (const line of output.split("\n")) {
        if (!line.trim()) continue
        const message = JSON.parse(line)
        if (message.id === 2) { clearTimeout(timer); child.kill(); resolve(message.result.tools.length) }
      }
    })
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "smoke", version: "1" } } })}\n`)
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`)
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" })}\n`)
  })
  check(tools > 0, "MCP listed no tools")
  evidence.push(`mcp:${tools}-tools`)
  process.stdout.write(`${JSON.stringify({ binary, ok: true, evidence })}\n`)
} finally {
  await rm(scratch, { recursive: true, force: true })
}
