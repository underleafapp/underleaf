import { access, constants } from "node:fs/promises"
import { homedir } from "node:os"
import { delimiter, join } from "node:path"
import { CliInputError, flagBoolean, flagValue, resolveCliPath, type ParsedArguments } from "../arguments"
import { claudeSkillStore, codexSkillStore, connectClaude, connectCodex, type SkillStore } from "./connect"
import { UNDERLEAF_SKILL } from "./skill"

type Agent = "claude" | "codex"

export interface SetupDependencies {
  /** Whether an agent's command is on PATH. */
  onPath(command: string): Promise<boolean>
  connect(agent: Agent, args: ParsedArguments): Promise<Record<string, unknown>>
  skills(agent: Agent): SkillStore
}

const AGENTS: readonly { agent: Agent; command: string; product: string }[] = [
  { agent: "claude", command: "claude", product: "Claude Code" },
  { agent: "codex", command: "codex", product: "Codex" },
]

/**
 * Connect every agent found on PATH: register the MCP server at user scope and
 * install the Underleaf skill. Install scripts run this after installing, and
 * `underleaf update` runs it with `--skills-only` to refresh installed skills.
 * One agent failing does not stop the others.
 */
export async function runSetup(args: ParsedArguments, dependencies: SetupDependencies = defaultDependencies()): Promise<Record<string, unknown>> {
  const skillsOnly = flagBoolean(args, "skills-only")
  const noSkill = flagBoolean(args, "no-skill")
  // The MCP server's allowed root: the home directory, so agents can work in any project.
  const rootPath = resolveCliPath(flagValue(args, "root") ?? homedir())
  const tools = flagValue(args, "tools")
  if (tools !== undefined && tools !== "all" && tools !== "core") throw new CliInputError("--tools must be all or core.")
  const agents: Record<string, unknown>[] = []

  for (const { agent, command, product } of AGENTS) {
    const store = dependencies.skills(agent)
    if (skillsOnly) {
      if (!await store.installed()) continue
      agents.push({ agent, product, skillPath: await store.install(UNDERLEAF_SKILL), skillUpdated: true })
      continue
    }
    if (!await dependencies.onPath(command)) {
      agents.push({ agent, product, found: false })
      continue
    }
    try {
      const flags = new Map<string, string | true>([["root", rootPath]])
      if (noSkill) flags.set("no-skill", true)
      if (tools !== undefined) flags.set("tools", tools)
      const result = await dependencies.connect(agent, { command: ["connect", agent], positional: [], flags })
      // `connect claude` installs its own skill; Codex's is installed here.
      const skillPath = agent === "codex" && !noSkill ? await store.install(UNDERLEAF_SKILL) : result.skillPath
      agents.push({ agent, product, found: true, configured: result.configured === true, ...(typeof skillPath === "string" ? { skillPath } : {}) })
    } catch (error) {
      agents.push({ agent, product, found: true, configured: false, error: error instanceof Error ? error.message : String(error) })
    }
  }

  if (skillsOnly) return { skillsOnly: true, agents }
  const connected = agents.filter(entry => entry.configured === true).map(entry => entry.product as string)
  return {
    rootPath,
    tools: tools ?? "all",
    agents,
    next: connected.length > 0
      ? `Restart ${connected.join(" and ")} to load the Underleaf tools.`
      : "No supported agent was found on PATH. Install Claude Code or Codex, then run 'underleaf setup'. Other MCP clients can start 'underleaf mcp serve --root <folder>'.",
  }
}

function defaultDependencies(): SetupDependencies {
  return {
    onPath: commandOnPath,
    connect: (agent, args) => agent === "claude" ? connectClaude(args) : connectCodex(args),
    skills: agent => agent === "claude" ? claudeSkillStore() : codexSkillStore(),
  }
}

export async function commandOnPath(command: string, env: NodeJS.ProcessEnv = process.env): Promise<boolean> {
  const extensions = process.platform === "win32" ? (env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";") : [""]
  for (const directory of (env.PATH ?? "").split(delimiter).filter(Boolean)) {
    for (const extension of extensions) {
      try {
        await access(join(directory, `${command}${extension}`), process.platform === "win32" ? constants.F_OK : constants.X_OK)
        return true
      } catch { /* keep looking */ }
    }
  }
  return false
}
