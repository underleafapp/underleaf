import { readFile } from "node:fs/promises"
import { homedir } from "node:os"
import path from "node:path"
import { LOCAL_AGENT_DEFAULT_MODEL, type LocalAgentChoice, type LocalAgentId, type LocalAgentModel } from "@underleaf/contracts/agent/local-agent"

/**
 * The models each agent offers on this computer, for the Agent panel's menu.
 *
 * Claude takes its `--model` aliases, which always name the latest model of
 * each family. Codex keeps the list its account can use in
 * `$CODEX_HOME/models_cache.json` (refreshed by Codex itself); a model there
 * also lists the thinking levels it takes. The default entry names what each
 * agent is set to, when its settings say.
 */
export async function agentModels(agent: LocalAgentId, env: NodeJS.ProcessEnv = process.env): Promise<LocalAgentModel[]> {
  return agent === "claude" ? claudeModels(env) : codexModels(env)
}

/** The flags-ready pick: a model and effort the agent lists, else nothing (its own setting). */
export function pickModel(models: readonly LocalAgentModel[], model: string | undefined, effort: string | undefined): { model?: string; effort?: string } {
  const picked = model && model !== LOCAL_AGENT_DEFAULT_MODEL ? models.find((candidate) => candidate.id === model) : undefined
  const efforts = (picked ?? models[0])?.efforts ?? []
  const level = effort && effort !== LOCAL_AGENT_DEFAULT_MODEL && efforts.some((candidate) => candidate.id === effort) ? effort : undefined
  return { ...(picked ? { model: picked.id } : {}), ...(level ? { effort: level } : {}) }
}

const CLAUDE_ALIASES: readonly LocalAgentChoice[] = [
  { id: "opus", label: "Opus", description: "Most capable, for hard edits" },
  { id: "sonnet", label: "Sonnet", description: "Fast and capable" },
  { id: "haiku", label: "Haiku", description: "Quickest, for small changes" },
]

async function claudeModels(env: NodeJS.ProcessEnv): Promise<LocalAgentModel[]> {
  const configDir = env.CLAUDE_CONFIG_DIR || path.join(env.HOME || homedir(), ".claude")
  const settings = await readJson(path.join(configDir, "settings.json"))
  const configured = env.ANTHROPIC_MODEL || (isRecord(settings) && typeof settings.model === "string" ? settings.model : undefined)
  const name = configured ? CLAUDE_ALIASES.find((alias) => configured.startsWith(alias.id))?.label ?? configured : undefined
  return [
    { id: LOCAL_AGENT_DEFAULT_MODEL, label: "Default", description: name ? `Your Claude setting: ${name}` : "Whatever Claude is set to" },
    ...CLAUDE_ALIASES,
  ]
}

const EFFORT_LABELS: Readonly<Record<string, string>> = {
  none: "None", minimal: "Minimal", low: "Low", medium: "Medium", high: "High", xhigh: "Extra high", max: "Max", ultra: "Ultra",
}

/** Used when Codex has no model list yet (it writes one on first use). */
const CODEX_FALLBACK_EFFORTS: readonly LocalAgentChoice[] = [
  { id: "low", label: "Low", description: "Answers fastest" },
  { id: "medium", label: "Medium", description: "A middle ground" },
  { id: "high", label: "High", description: "Thinks longer before it edits" },
]

async function codexModels(env: NodeJS.ProcessEnv): Promise<LocalAgentModel[]> {
  const home = env.CODEX_HOME || path.join(env.HOME || homedir(), ".codex")
  const [cache, config] = await Promise.all([
    readJson(path.join(home, "models_cache.json")),
    readFile(path.join(home, "config.toml"), "utf8").catch(() => ""),
  ])
  const listed = isRecord(cache) && Array.isArray(cache.models) ? cache.models.filter(isRecord) : []
  const models = listed
    .filter((entry) => typeof entry.slug === "string" && entry.visibility === "list")
    .sort((a, b) => (typeof a.priority === "number" ? a.priority : 0) - (typeof b.priority === "number" ? b.priority : 0))
    .map((entry): LocalAgentModel => {
      const efforts = codexEfforts(entry.supported_reasoning_levels)
      return {
        id: entry.slug as string,
        label: typeof entry.display_name === "string" && entry.display_name.trim() ? entry.display_name : entry.slug as string,
        description: typeof entry.description === "string" ? entry.description : "",
        ...(efforts.length > 0 ? { efforts: withDefault(efforts, "Whatever Codex is set to") } : {}),
      }
    })

  const configuredModel = tomlString(config, "model")
  const configuredEffort = tomlString(config, "model_reasoning_effort")
  const current = models.find((model) => model.id === configuredModel)
  const name = current?.label ?? configuredModel
  const defaultEfforts = current?.efforts?.slice(1) ?? (models.length === 0 ? CODEX_FALLBACK_EFFORTS : models[0]?.efforts?.slice(1) ?? [])
  const effortName = configuredEffort ? EFFORT_LABELS[configuredEffort] ?? configuredEffort : undefined
  return [
    {
      id: LOCAL_AGENT_DEFAULT_MODEL,
      label: "Default",
      description: name ? `Your Codex setting: ${name}` : "Whatever Codex is set to",
      efforts: withDefault(defaultEfforts, effortName ? `Your Codex setting: ${effortName}` : "Whatever Codex is set to"),
    },
    ...models,
  ]
}

function codexEfforts(levels: unknown): LocalAgentChoice[] {
  if (!Array.isArray(levels)) return []
  return levels.filter(isRecord).flatMap((level) => typeof level.effort === "string" && /^[a-z]{1,16}$/.test(level.effort)
    ? [{ id: level.effort, label: EFFORT_LABELS[level.effort] ?? level.effort, description: typeof level.description === "string" ? level.description : "" }]
    : [])
}

function withDefault(efforts: readonly LocalAgentChoice[], description: string): LocalAgentChoice[] {
  return [{ id: LOCAL_AGENT_DEFAULT_MODEL, label: "Default", description }, ...efforts]
}

/** A top-level `key = "value"` from a TOML file (before the first table). */
function tomlString(source: string, key: string): string | undefined {
  const top = source.split(/^\s*\[/m)[0] ?? ""
  const match = new RegExp(`^\\s*${key}\\s*=\\s*["']([^"']+)["']`, "m").exec(top)
  return match?.[1]
}

async function readJson(file: string): Promise<unknown> {
  try { return JSON.parse(await readFile(file, "utf8")) } catch { return undefined }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
