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
  if (agent === "antigravity") return [{ id: LOCAL_AGENT_DEFAULT_MODEL, label: "Default", description: "Whatever Antigravity is set to" }]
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
  const home = env.HOME || homedir()
  const configDir = env.CLAUDE_CONFIG_DIR || path.join(home, ".claude")
  const [settings, state] = await Promise.all([
    readJson(path.join(configDir, "settings.json")),
    readJson(env.CLAUDE_CONFIG_DIR ? path.join(configDir, ".claude.json") : path.join(home, ".claude.json")),
  ])
  const versions = claudeVersions(state)
  const aliases = CLAUDE_ALIASES.map((alias) => versions[alias.id] ? { ...alias, label: `${alias.label} ${versions[alias.id]}` } : alias)
  const configured = env.ANTHROPIC_MODEL || (isRecord(settings) && typeof settings.model === "string" ? settings.model : undefined)
  const name = configured ? claudeModelName(configured) ?? aliases.find((alias) => configured.startsWith(alias.id))?.label ?? configured : undefined
  return [
    { id: LOCAL_AGENT_DEFAULT_MODEL, label: "Default", description: name ? `Your Claude setting: ${name}` : "Whatever Claude is set to" },
    ...aliases,
  ]
}

const CLAUDE_MODEL_ID = /^claude-(opus|sonnet|haiku|fable)-(\d+)(?:-(\d{1,2}))?(?:\[[a-z0-9]+\])?$/

/** "claude-haiku-5-5" → "Haiku 5.5". */
export function claudeModelName(id: string): string | undefined {
  const match = CLAUDE_MODEL_ID.exec(id)
  if (!match) return undefined
  const family = match[1] as string
  return `${family[0]?.toUpperCase()}${family.slice(1)} ${match[2]}${match[3] ? `.${match[3]}` : ""}`
}

/**
 * The newest version of each family Claude knows about, from the model ids it
 * caches in `~/.claude.json` (prices and extra menu options). The aliases
 * always run the newest one, so this names what `--model opus` will be.
 */
export function claudeVersions(state: unknown): Record<string, string> {
  if (!isRecord(state)) return {}
  const ids = [
    ...(isRecord(state.additionalModelCostsCache) ? Object.keys(state.additionalModelCostsCache) : []),
    ...(Array.isArray(state.additionalModelOptionsCache) ? state.additionalModelOptionsCache.flatMap((option) => isRecord(option) && typeof option.value === "string" ? [option.value] : []) : []),
  ]
  const newest: Record<string, [number, number]> = {}
  for (const id of ids) {
    const match = CLAUDE_MODEL_ID.exec(id)
    if (!match) continue
    const version: [number, number] = [Number(match[2]), Number(match[3] ?? 0)]
    const current = newest[match[1] as string]
    if (!current || version[0] > current[0] || (version[0] === current[0] && version[1] > current[1])) newest[match[1] as string] = version
  }
  return Object.fromEntries(Object.entries(newest).map(([family, [major, minor]]) => [family, minor ? `${major}.${minor}` : `${major}`]))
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
