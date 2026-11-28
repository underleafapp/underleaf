import path from "node:path"
import os from "node:os"
import { spawn } from "node:child_process"
import { createWriteStream } from "node:fs"
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises"
import { extractVerifiedReleaseArchive } from "./cli-artifact.mjs"

// This authenticated acceptance check is deliberately separate from unattended CI.
// It exercises the installed product through an actual Codex session, then checks
// the native document and artifacts independently of the agent's final response.
const version = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")).version
const expectedRelease = `underleaf-${version}-${process.platform}-${process.arch}`
const archive = path.resolve(process.argv[2] ?? `release-cli/${expectedRelease}.tar.gz`)
const codex = process.argv[3] ?? "codex"
const cliSandbox = process.env.UNDERLEAF_CODEX_CLI_SANDBOX ?? "workspace-write"
if (!["workspace-write", "danger-full-access"].includes(cliSandbox)) throw new Error("Choose a supported CLI acceptance sandbox.")
const extracted = await extractVerifiedReleaseArchive(archive, { expectedRelease })
try {
const release = extracted.directory
const workspace = await mkdtemp(path.join(os.tmpdir(), "underleaf-codex-acceptance-"))
const runtime = path.join(release, "runtime", process.platform === "win32" ? "node.exe" : "node")
const main = path.join(release, "lib/main.js")
const schemaFile = path.join(workspace, "result.schema.json")
await writeFile(schemaFile, JSON.stringify({
  type: "object", additionalProperties: false,
  properties: {
    documentPath: { type: "string" }, pdfPath: { type: "string" }, previewPath: { type: "string" },
    result: { type: "string", enum: ["passed", "failed"] }, detail: { type: "string" },
  }, required: ["documentPath", "pdfPath", "previewPath", "result", "detail"],
}))

function checkedPath(project, relative) {
  if (typeof relative !== "string" || relative.length === 0) throw new Error("The acceptance result is missing an output path.")
  const resolved = path.resolve(project, relative)
  const within = path.relative(project, resolved)
  if (within === ".." || within.startsWith(`..${path.sep}`) || path.isAbsolute(within)) {
    throw new Error("The acceptance output escaped its disposable project.")
  }
  return resolved
}

async function verifyOutputs(project, resultFile) {
  const result = JSON.parse(await readFile(resultFile, "utf8"))
  if (result.result !== "passed") throw new Error(`Codex reported a failed workflow: ${result.detail}`)
  const document = JSON.parse(await readFile(checkedPath(project, result.documentPath), "utf8"))
  if (document.version !== 2 || !Array.isArray(document.content)) throw new Error("Codex did not save a native V2 document.")
  const ids = new Set()
  const types = new Set()
  const text = []
  function visit(node) {
    if (typeof node.text === "string") { text.push(node.text); return }
    if (typeof node.id !== "string" || !node.id || ids.has(node.id)) throw new Error("The saved document has missing or duplicate node IDs.")
    ids.add(node.id)
    types.add(node.type)
    if (!Array.isArray(node.children)) throw new Error("A native node is missing children.")
    node.children.forEach(visit)
  }
  document.content.forEach(visit)
  for (const type of ["h1", "table", "equation", "mermaid"]) {
    if (!types.has(type)) throw new Error(`The saved native document is missing ${type}.`)
  }
  if (!text.join(" ").includes("Revision verified")) throw new Error("The agent did not persist its final revision.")
  const pdf = await readFile(checkedPath(project, result.pdfPath))
  if (pdf.subarray(0, 5).toString() !== "%PDF-") throw new Error("The PDF output is invalid.")
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs")
  const parsedPdf = await getDocument({ data: Uint8Array.from(pdf), useSystemFonts: false }).promise
  let pdfText = ""
  try {
    for (let pageNumber = 1; pageNumber <= parsedPdf.numPages; pageNumber++) {
      const page = await parsedPdf.getPage(pageNumber)
      const content = await page.getTextContent()
      pdfText += content.items.filter(item => "str" in item).map(item => item.str).join(" ") + "\n"
      page.cleanup()
    }
  } finally { await parsedPdf.destroy() }
  if (!pdfText.includes("Revision verified")) throw new Error("The final PDF does not contain the persisted final edit.")
  const png = await readFile(checkedPath(project, result.previewPath))
  if (!png.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) throw new Error("The page preview is invalid.")
  return { nodes: ids.size, pdfBytes: pdf.length, previewBytes: png.length }
}

async function execute(mode) {
  const project = path.join(workspace, mode)
  const state = path.join(project, ".underleaf-state")
  await mkdir(project)
  const resultFile = path.join(project, "result.json")
  const logFile = path.join(project, "codex.jsonl")
  const cliInstruction = mode === "cli"
    ? `Use only the installed Underleaf CLI for document mutations and rendering. Its invocation is ${JSON.stringify(runtime)} ${JSON.stringify(main)}. Pass --root ${JSON.stringify(project)} --json. Inspect help and capabilities for supported commands; do not implement your own editor or renderer.`
    : "Use only the underleaf MCP tools for document mutations and rendering. Discover the supplied tool schemas. Do not use the shell to mutate the document or generate artifacts. You may use the shell only to copy a returned artifact to the requested output path if the tools cannot write it themselves."
  const prompt = [
    "Run an end-to-end acceptance check of an installed Underleaf build in this disposable project.",
    cliInstruction,
    "Create a local native document titled Codex acceptance. Add a heading, paragraph, native table, E=mc^2 equation, and a vertical Mermaid flowchart with Create, Edit, and Render nodes. Use canonical schemas from capabilities, explicit targets, observed revisions, and unique operation IDs.",
    "Render PDF and a PNG page preview, inspect the render diagnostics, then make a final native edit adding the exact text Revision verified. Read the document again to verify that edit persisted. Render the final PDF and preview to acceptance.pdf and acceptance.png inside this project. Keep the native .underleaf file inside this project as well.",
    "The PDF can span multiple pages. Inspect previews of every rendered page to verify that the diagram and final text are visible and no figure is clipped; do not assume every node is on page 1. Keep acceptance.png as the first-page preview, and keep additional page previews for review.",
    "Do not change any source code, install packages, use a browser, sign in to Underleaf, or access cloud documents. The complete installed local runtime should work with no browser open.",
    "Return the requested JSON result with paths relative to this project. If any operation fails, investigate the structured error and correct the request. Report failure honestly if the product cannot complete the workflow.",
  ].join("\n\n")
  const args = [
    "exec", "--ignore-user-config", "--ephemeral", "--skip-git-repo-check", "--color", "never",
    "--sandbox", mode === "cli" ? cliSandbox : "workspace-write", "-C", project, "-m", "gpt-6-luna",
    "-c", 'model_reasoning_effort="max"', "-c", 'approval_policy="never"',
    "--output-schema", schemaFile, "--output-last-message", resultFile, "--json",
  ]
  if (mode === "mcp") {
    args.push(
      "-c", `mcp_servers.underleaf.command=${JSON.stringify(runtime)}`,
      "-c", `mcp_servers.underleaf.args=${JSON.stringify([main, "mcp", "serve", "--root", project, "--state-directory", state])}`,
      "-c", "mcp_servers.underleaf.startup_timeout_sec=60",
      "-c", "mcp_servers.underleaf.tool_timeout_sec=180",
      // This disposable acceptance prompt explicitly authorizes every mutation.
      // Keep its tool grant scoped to Underleaf without changing user config.
      "-c", 'mcp_servers.underleaf.default_tools_approval_mode="approve"',
    )
  }
  args.push(prompt)
  const output = createWriteStream(logFile, { mode: 0o600 })
  const child = spawn(codex, args, { cwd: project, env: { ...process.env, UNDERLEAF_CONFIG_DIR: state }, stdio: ["ignore", "pipe", "pipe"] })
  child.stdout.pipe(output, { end: false })
  child.stderr.pipe(output, { end: false })
  let timedOut = false
  let killDeadline
  const deadline = setTimeout(() => {
    timedOut = true
    child.kill("SIGTERM")
    killDeadline = setTimeout(() => child.kill("SIGKILL"), 2_000)
  }, 15 * 60_000)
  try {
    await new Promise((resolve, reject) => {
      child.once("error", reject)
      child.once("close", (code, signal) => code === 0 && !timedOut ? resolve() : reject(new Error(timedOut ? `${mode} Codex acceptance exceeded its deadline; see ${logFile}` : `${mode} Codex acceptance exited ${signal ?? code}; see ${logFile}`)))
    })
  } finally {
    clearTimeout(deadline)
    clearTimeout(killDeadline)
    await new Promise(resolve => output.end(resolve))
  }
  if (timedOut) throw new Error(`${mode} Codex acceptance exceeded its deadline; see ${logFile}`)
  const proof = await verifyOutputs(project, resultFile)
  process.stdout.write(`${mode}: saved native content, final revision, PDF (${proof.pdfBytes} bytes), and PNG (${proof.previewBytes} bytes) verified.\n`)
  return { mode, ...proof, project, logFile }
}

process.stdout.write(`Acceptance evidence: ${workspace}\n`)
const results = []
const failures = []
for (const mode of ["cli", "mcp"]) {
  try { results.push({ status: "passed", ...(await execute(mode)) }) }
  catch (error) {
    const message = error instanceof Error ? error.message : "Acceptance failed."
    failures.push(error)
    results.push({ mode, status: "failed", message })
    process.stderr.write(`${message}\n`)
  }
}
await writeFile(path.join(workspace, "acceptance.json"), JSON.stringify(results, null, 2))
if (failures.length) throw new AggregateError(failures, `Codex acceptance failed; see ${path.join(workspace, "acceptance.json")}`)
} finally {
  await extracted.cleanup()
}
