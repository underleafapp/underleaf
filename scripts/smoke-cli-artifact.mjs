import path from "node:path"
import os from "node:os"
import { mkdtemp, writeFile, readFile, rm, stat } from "node:fs/promises"
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import { manageInstallation } from "./cli-installation.mjs"
import { extractVerifiedReleaseArchive } from "./cli-artifact.mjs"

const run = promisify(execFile)
const version = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")).version
const expectedRelease = `underleaf-${version}-${process.platform}-${process.arch}`
const archive = path.resolve(process.argv[2] ?? `release-cli/${expectedRelease}.tar.gz`)
const root = await mkdtemp(path.join(os.tmpdir(), "underleaf-installed-smoke-"))
const project = path.join(root, "project")
const state = path.join(root, "state")
const prefix = path.join(root, "Installed Underleaf 文档")
const node = path.join(prefix, "bootstrap", process.platform === "win32" ? "node.exe" : "node")
const main = path.join(prefix, "launcher.mjs")
const environment = { ...process.env, UNDERLEAF_CONFIG_DIR: state, PATH: process.platform === "win32" ? process.env.SystemRoot : "/usr/bin:/bin", HTTP_PROXY: "http://127.0.0.1:1", HTTPS_PROXY: "http://127.0.0.1:1" }
const assert = (condition, message) => { if (!condition) throw new Error(message) }
let cli
let extracted
const activeJobs = new Set()
try {
  extracted = await extractVerifiedReleaseArchive(archive, { expectedRelease })
  const release = extracted.directory
  cli = async (...args) => JSON.parse((await run(node, [main, ...args, "--root", project, "--json"], { env: environment, cwd: project, timeout: 120_000, maxBuffer: 3_000_000 })).stdout)
  const { mkdir } = await import("node:fs/promises")
  await mkdir(project)
  const installation = await manageInstallation({ releaseDirectory: release, prefix })
  if (process.platform !== "win32") {
    const launched = JSON.parse((await run(installation.command, ["capabilities", "--root", project, "--json"], { env: environment, cwd: project, timeout: 30_000 })).stdout)
    assert(launched.apiVersion === 1, "The installed executable launcher did not return capabilities")
  }
  const created = await cli("documents", "create", "--title", "Installed verification 文档", "--operation-id", "artifact-create")
  assert(created.target?.kind === "local" && typeof created.target.path === "string" && typeof created.revision === "string", "Installed document creation did not return a native target and revision")
  const target = `file:${created.target.path}`
  const read = await cli("document", "read", "--target", target)
  assert(read.revision === created.revision && read.target.path === created.target.path, "Installed document creation was not readable in another process")
  const operations = path.join(project, "operations.json")
  await writeFile(operations, JSON.stringify([
    { name: "insertNodes", args: { nodes: [
      { id: "installed-heading", type: "h1", children: [{ text: "Installed Underleaf verification" }] },
      { id: "installed-math", type: "equation", texExpression: "E = mc^2", children: [{ text: "" }] },
      { id: "installed-table", type: "table", children: [{ id: "installed-row", type: "tr", children: [{ id: "installed-cell", type: "td", children: [{ id: "installed-cell-text", type: "p", children: [{ text: "Native table" }] }] }] }] },
      { id: "installed-diagram", type: "mermaid", source: "graph LR\n  A[Local] --> B[PDF]", children: [{ text: "" }] },
    ] } },
  ]))
  const applied = await cli("document", "apply", "--target", target, "--operations", operations, "--file-digest", read.fileDigest, "--operation-id", "artifact-edit")
  assert(applied.ok === true, "Installed native editing did not commit")
  for (const format of ["pdf", "png", "typst", "html", "markdown"]) {
    // Start without waiting, then observe it from another installed process.
    const job = await cli("render", "--target", target, "--format", format, "--operation-id", `artifact-${format}`)
    activeJobs.add(job.jobId)
    let result
    const deadline = Date.now() + 120_000
    do {
      result = await cli("jobs", "status", "--job-id", job.jobId)
      if (!["queued", "running"].includes(result.status)) break
      await new Promise(resolve => setTimeout(resolve, 100))
    } while (Date.now() < deadline)
    if (!["queued", "running"].includes(result.status)) activeJobs.delete(job.jobId)
    assert(result.status === "succeeded", `${format} job failed: ${JSON.stringify(result.diagnostics)}`)
    assert(result.provenance?.revision, `${format} is missing capture provenance`)
    const output = path.join(project, `${format}.artifact`)
    await cli("jobs", "artifact", "--artifact-id", result.artifacts[0].id, "--out", output)
    assert((await stat(output)).size > 0, `${format} artifact is empty`)
    if (format === "pdf") assert((await readFile(output)).subarray(0, 5).toString() === "%PDF-", "Invalid PDF artifact")
  }
  const markdown = path.join(project, "import.md")
  await writeFile(markdown, "# Persistent import\n\nImported in an installed process.")
  const review = await cli("import", "preview", "--source", markdown, "--create-path", path.join(project, "imported.underleaf"))
  const restoredReview = await cli("import", "read", "--review-id", review.reviewId)
  assert(restoredReview.candidate.content.length > 0, "Installed import review did not survive process exit")
  const selectedId = restoredReview.candidate.content[0].id
  const imported = await cli("import", "commit", "--review-id", review.reviewId, "--source-digest", review.sourceDigest, "--selected-items", selectedId, "--operation-id", "artifact-import-commit", "--create-path", path.join(project, "imported.underleaf"))
  assert(imported.target?.kind === "local" && typeof imported.revision === "string", "Installed selected import did not commit")
  const importedRead = await cli("document", "read", "--target", `file:${imported.target.path}`)
  assert(importedRead.content.length === 1 && importedRead.content[0].id === selectedId, "Installed import did not persist exactly the selected native item")

  const transport = new StdioClientTransport({ command: node, args: [main, "mcp", "serve", "--root", project, "--state-directory", state], env: Object.fromEntries(Object.entries(environment).filter(([, value]) => typeof value === "string")) })
  const client = new Client({ name: "installed-artifact-verification", version: "1" })
  try {
    await client.connect(transport)
    const tools = await client.listTools()
    assert(tools.tools.some(tool => tool.name === "underleaf_document"), "Installed MCP document tools are missing")
    const result = await client.callTool({ name: "underleaf_document", arguments: { action: "read", target: created.target } })
    assert(result.isError !== true, "Installed MCP document read failed")
  } finally { await client.close(); await transport.close() }
  process.stdout.write(`Installed ${process.platform}-${process.arch}: native editing, five local formats, durable jobs/import reviews, and MCP passed.\n`)
  const archiveBytes = (await stat(archive)).size
  let installedPrefixKiB = null
  let installedPrefixSizeNote = null
  if (process.platform === "win32") installedPrefixSizeNote = "not measured: du -sk is unavailable on the Windows runner"
  else {
    const { stdout } = await run("du", ["-sk", prefix], { timeout: 30_000 })
    installedPrefixKiB = Number(stdout.trim().split(/\s+/)[0])
    if (!Number.isSafeInteger(installedPrefixKiB) || installedPrefixKiB < 0) throw new Error("Could not measure the installed CLI prefix with du -sk.")
  }
  process.stdout.write(`CLI_ARTIFACT_EVIDENCE ${JSON.stringify({ status: "passed", target: `${process.platform}-${process.arch}`, archive: path.basename(archive), archiveBytes, installedPrefixKiB, installedPrefixSizeNote })}\n`)
} finally {
  for (const jobId of activeJobs) {
    try { await cli("jobs", "cancel", "--job-id", jobId) }
    catch (error) { process.stderr.write(`Smoke cleanup could not cancel ${jobId}: ${error.message}\n`) }
  }
  try { await rm(root, { recursive: true, force: true }) }
  finally { if (extracted) await extracted.cleanup() }
}
