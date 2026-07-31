/**
 * Agent eval harness — drives the real agent loop against real models and
 * reports pass/fail per fixture.
 *
 * Usage:
 *   AGENT_EVAL_CONFIRM=1 bun run agent:eval  # uses .dev.vars or env API keys
 *   EVAL_MODEL=gpt-5.4-mini bun run agent:eval
 *   EVAL_PLAN=free bun run agent:eval        # default premium
 *   EVAL_MAX=5 bun run agent:eval            # first N fixtures only
 *
 * NOTE: this makes real (paid) model API calls. AGENT_EVAL_CONFIRM=1 is
 * required when API keys are present so the harness can never run by accident.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { runAgentLoop } from "../run-agent"
import type { Env, Session } from "../types"
import { EVAL_FIXTURES, type EvalFixture } from "./fixtures"

const EVAL_DIR = dirname(fileURLToPath(import.meta.url))
const FIXTURE_TIMEOUT_MS = 200_000

function loadEnvVars(): Record<string, string> {
  const vars: Record<string, string> = {}
  const candidates = [
    join(process.cwd(), ".dev.vars"),
    join(EVAL_DIR, "..", "..", "..", ".dev.vars"),
  ]
  for (const path of candidates) {
    if (!existsSync(path)) continue
    const content = readFileSync(path, "utf8")
    for (const line of content.split("\n")) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith("#")) continue
      const eq = trimmed.indexOf("=")
      if (eq === -1) continue
      const key = trimmed.slice(0, eq).trim()
      let value = trimmed.slice(eq + 1).trim()
      if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1)
      vars[key] = value
    }
    break
  }
  return vars
}

function makeFakeDb() {
  const run = async () => ({ meta: { changes: 1 } })
  const first = async () => null
  const all = async () => ({ results: [] })
  return { prepare: () => ({ bind: () => ({ run, first, all }) }) }
}

const writer = {
  write: async () => undefined,
  close: async () => undefined,
  ready: Promise.resolve(undefined),
  closed: Promise.resolve(undefined),
  locked: false,
}

async function runFixture(fixture: EvalFixture, env: Env, modelPreference: string, userPlan: string): Promise<{ pass: boolean; issues: string[]; events: any[] }> {
  const seed = fixture.seed()
  const session: Session = {
    id: `eval-${fixture.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    messages: [...(seed.messages ?? []), { role: "user", content: fixture.message }],
    blocks: seed.blocks,
    blocksVersion: 0,
    title: seed.title ?? "Eval Document",
    pdfOptions: {},
    status: "active",
    updatedAt: Date.now(),
    compilationFixCount: 0,
  }

  const events: any[] = []
  const send = async (data: unknown) => { events.push(data) }
  const logger = { info: () => undefined, warn: () => undefined, error: () => undefined, debug: () => undefined } as any

  try {
    await Promise.race([
      runAgentLoop({
        env, session, userId: "eval-user", send, writer: writer as any,
        userKeys: undefined, userPlan, logger,
        modelPreference, reasoningEffort: undefined, didReserve: false,
      }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("fixture timeout")), FIXTURE_TIMEOUT_MS)),
    ])
  } catch (err) {
    return { pass: false, issues: ["agent loop error: " + String(err)], events }
  }

  let checkResult: { pass: boolean; issues: string[] }
  try {
    checkResult = fixture.check(session)
  } catch (err) {
    checkResult = { pass: false, issues: ["fixture check threw: " + String(err)] }
  }

  if (session.status !== "complete" && checkResult.pass) {
    checkResult = { pass: false, issues: ["agent did not complete the task (status: " + session.status + ")"] }
  }

  return { ...checkResult, events }
}

async function main() {
  const envVars = loadEnvVars()
  const openAiKeys = process.env.OPENAI_API_KEY || envVars.OPENAI_API_KEY || envVars.OPENAI_API_KEYS
  const geminiKeys = process.env.GEMINI_API_KEY || envVars.GEMINI_API_KEY || envVars.GEMINI_API_KEYS

  if (!openAiKeys && !geminiKeys) {
    console.error("No API keys found. Set OPENAI_API_KEY or GEMINI_API_KEY (or add them to .dev.vars).")
    process.exit(1)
  }

  const confirmed = process.env.AGENT_EVAL_CONFIRM === "1" || process.env.AGENT_EVAL_CONFIRM === "true"
  if (!confirmed) {
    console.error("Refusing to run: API keys found but AGENT_EVAL_CONFIRM=1 is not set. This harness makes real (paid) model API calls.")
    process.exit(1)
  }

  const env: Env = {
    AGENT_SESSIONS: {} as KVNamespace,
    DB: makeFakeDb() as unknown as D1Database,
    ...(openAiKeys ? { OPENAI_API_KEY: openAiKeys } : {}),
    ...(geminiKeys ? { GEMINI_API_KEY: geminiKeys } : {}),
  }

  const modelPreference = process.env.EVAL_MODEL || "auto"
  const userPlan = process.env.EVAL_PLAN || "premium"
  const maxRaw = process.env.EVAL_MAX ? parseInt(process.env.EVAL_MAX, 10) : Number.POSITIVE_INFINITY
  const maxFixtures = Number.isFinite(maxRaw) ? maxRaw : EVAL_FIXTURES.length
  const fixtures = EVAL_FIXTURES.slice(0, maxFixtures)

  console.log(`Agent eval — model: ${modelPreference}, plan: ${userPlan}, fixtures: ${fixtures.length}`)
  console.log(`(real API calls — tokens will be consumed)\n`)

  const results: Array<{ id: string; name: string; pass: boolean; issues: string[] }> = []
  let passed = 0

  for (const fx of fixtures) {
    const started = Date.now()
    process.stdout.write(`  ${fx.id} ... `)
    const r = await runFixture(fx, env, modelPreference, userPlan)
    const elapsed = ((Date.now() - started) / 1000).toFixed(1)
    if (r.pass) {
      passed++
      console.log(`PASS (${elapsed}s)`)
    } else {
      console.log(`FAIL (${elapsed}s)`)
      for (const issue of r.issues) console.log(`      - ${issue}`)
      for (const e of r.events.slice(-6)) {
        const name = typeof e?.toolName === "string" ? e.toolName : e?.type
        const detail = e?.error ?? e?.question ?? (typeof e?.content === "string" ? String(e.content).slice(0, 60) : undefined)
        console.log(`      · ${name ?? e?.type}${detail ? ": " + String(detail).slice(0, 100) : ""}`)
      }
    }
    results.push({ id: fx.id, name: fx.name, pass: r.pass, issues: r.issues })
  }

  const pct = fixtures.length > 0 ? Math.round((passed / fixtures.length) * 100) : 0
  console.log(`\n${passed}/${fixtures.length} passed (${pct}%)`)

  const outDir = join(EVAL_DIR, "results")
  mkdirSync(outDir, { recursive: true })
  writeFileSync(
    join(outDir, "latest.json"),
    JSON.stringify({
      model: modelPreference,
      plan: userPlan,
      date: new Date().toISOString(),
      passed,
      total: fixtures.length,
      results,
    }, null, 2),
  )
  console.log(`Results written to eval/results/latest.json`)

  process.exit(passed === fixtures.length ? 0 : 1)
}

main().catch((err) => {
  console.error("Eval crashed:", err)
  process.exit(1)
})
