import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { McpSession } from "./mcp.mjs"
import { configuredProviders } from "./providers.mjs"
import { readDocument, tasks } from "./tasks.mjs"

const MAX_CALLS = 12
export const SUITE_VERSION = 1

export async function runTask(provider, task, root, binary) {
  const { ANTHROPIC_API_KEY, OPENAI_API_KEY, GEMINI_API_KEY, GH_TOKEN, ...env } = process.env
  const mcp = new McpSession(binary, ["--root", root], {
    ...env, UNDERLEAF_CONFIG_DIR: join(root, "config"), DO_NOT_TRACK: "1",
  })
  let calls = 0
  let failedCalls = 0
  let finished = false
  try {
    const server = await mcp.start()
    const original = await task.setup?.(mcp, root)
    const { tools } = await mcp.request("tools/list")
    const guides = await Promise.all(["academic", "visuals"].map((guide) => (
      mcp.request("resources/read", { uri: `underleaf://guide/${guide}` })
    )))
    const instructions = [
      server.instructions,
      "Complete the user's request in the working folder. Use the tools for file changes and give a short final answer.",
      ...guides.flatMap((guide) => guide.contents.map((content) => content.text)),
    ].join("\n\n")
    const next = provider.connect(instructions, task.prompt, tools)
    for (let round = 0; round <= MAX_CALLS; round++) {
      const step = await next()
      if (step.calls.length === 0) {
        finished = Boolean(step.text.trim())
        break
      }
      if (calls + step.calls.length > MAX_CALLS) break
      const results = []
      for (const { id, name, input } of step.calls) {
        calls++
        // Test documents stay in this run's folder. A model cannot publish them.
        const publishes = name === "underleaf_document" && ["share", "unshare", "open"].includes(input?.action)
        let result
        if (input === undefined) {
          result = { isError: true, content: [{ text: "The tool arguments are not valid JSON. Resend them as a JSON object." }] }
        } else if (publishes) {
          result = { isError: true, content: [{ text: "Browser and publishing actions are unavailable in this task. Finish with the requested local file." }] }
        } else {
          result = await mcp.call(name, input)
        }
        failedCalls += Number(Boolean(result.isError))
        results.push({ id, name, text: result.content.map((part) => part.text).join("\n"), error: Boolean(result.isError) })
      }
      step.appendResults(results)
    }

    const document = await readDocument(root, task.file).catch(() => null)
    const issues = finished ? [] : ["The agent did not finish within the tool-call budget."]
    if (!document) return { calls, failedCalls, success: false, broken: true, issues: [...issues, "The document is missing or invalid."] }
    const check = await mcp.call("underleaf_read", {
      action: "document_check", target: { kind: "local", path: task.file },
    })
    const diagnostics = check.structuredContent?.diagnostics?.filter((item) => item.severity === "error") ?? []
    if (check.isError) issues.push("The saved document could not be validated.")
    issues.push(...diagnostics.map((item) => item.message))
    const grade = await task.grade(root, document, original)
    issues.push(...grade.issues)
    return { calls, failedCalls, success: issues.length === 0, broken: grade.broken || Boolean(check.isError) || diagnostics.length > 0, issues }
  } finally {
    await mcp.close()
  }
}

export function summarize(results, taskList = tasks) {
  return Object.fromEntries([...new Set(results.map((item) => item.provider))].map((provider) => {
    const runs = results.filter((item) => item.provider === provider)
    const totals = { model: runs[0].model, successes: 0, broken: 0, calls: 0, failedCalls: 0, score: 0 }
    for (const run of runs) {
      totals.successes += Number(run.success)
      totals.broken += Number(run.broken)
      totals.calls += run.calls
      totals.failedCalls += run.failedCalls
      if (run.success) totals.score += run.calls <= taskList.find((task) => task.id === run.task).budget ? 3 : 2
    }
    return [provider, totals]
  }))
}

export function regressions(report, baseline) {
  const failures = []
  if (baseline && report.suiteVersion !== baseline.suiteVersion) {
    return ["The previous release used a different suite version. Supply a baseline scored with this suite."]
  }
  for (const [provider, run] of Object.entries(report.totals)) {
    if (run.successes !== tasks.length) failures.push(`${provider} passed ${run.successes} of ${tasks.length} tasks.`)
    if (run.broken) failures.push(`${provider} produced ${run.broken} broken output(s).`)
    const previous = baseline?.totals?.[provider]
    if (baseline && !Number.isInteger(previous?.score)) failures.push(`The baseline has no score for ${provider}.`)
    if (previous && run.score < previous.score) failures.push(`${provider} scored ${run.score}, down from ${previous.score}.`)
  }
  return failures
}

async function main() {
  const { values } = parseArgs({ options: {
    binary: { type: "string" }, baseline: { type: "string" }, out: { type: "string" },
  } })
  if (!values.binary || !values.out) throw new Error("Use --binary <underleaf-mcp> --out <report.json> [--baseline <previous report.json>].")
  const providers = configuredProviders(process.env)
  const binary = resolve(values.binary)
  const output = resolve(values.out)
  const previous = values.baseline ? JSON.parse(await readFile(values.baseline, "utf8")) : undefined
  await mkdir("test-results", { recursive: true })
  const folder = await mkdtemp(join(process.cwd(), "test-results", "agent-quality-"))
  const results = []
  try {
    for (const provider of providers) {
      for (const task of tasks) {
        const root = join(folder, provider.name, task.id)
        await mkdir(root, { recursive: true })
        const result = await runTask(provider, task, root, binary).catch((error) => ({
          calls: 0, failedCalls: 0, success: false, broken: false, issues: [`Benchmark error: ${error.message}`],
        }))
        const row = { provider: provider.name, model: provider.model, task: task.id, ...result }
        results.push(row)
        console.log(JSON.stringify(row))
      }
    }
  } finally {
    await rm(folder, { recursive: true, force: true })
    await mkdir(dirname(output), { recursive: true })
    const report = { suiteVersion: SUITE_VERSION, totals: summarize(results), results }
    await writeFile(output, `${JSON.stringify(report, null, 2)}\n`)
    if (results.length === providers.length * tasks.length) {
      const failures = regressions(report, previous)
      if (failures.length) throw new Error(failures.join("\n"))
    }
  }
}

if (import.meta.main) await main()
