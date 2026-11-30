import { homedir } from "node:os"
import { join, resolve } from "node:path"

export interface ParsedArguments {
  command: readonly string[]
  positional: readonly string[]
  flags: ReadonlyMap<string, string | true>
}

export const COMMAND_PATHS: readonly (readonly string[])[] = [
  ["guide"], ["capabilities"], ["doctor"], ["setup"], ["update"], ["version"], ["connect", "codex"], ["connect", "claude"], ["open"], ["telemetry"], ["telemetry", "on"], ["telemetry", "off"], ["operation", "receipt"],
  ["fonts", "list"], ["presets", "list"], ["presets", "apply"], ["styles", "list"], ["styles", "apply"], ["formats", "list"], ["schemas", "get"],
  ["documents", "list"], ["documents", "get"], ["documents", "create"], ["documents", "rename"], ["documents", "duplicate"], ["documents", "star"], ["documents", "trash"], ["documents", "restore"], ["documents", "delete"],
  ["document", "read"], ["document", "write"], ["document", "apply"], ["document", "diff"], ["document", "undo"], ["check"],
  ["publishing", "get"], ["publishing", "set"], ["variables", "get"], ["variables", "set"],
  ["bibliography", "import"],
  ["assets", "list"], ["assets", "read"], ["assets", "add"], ["assets", "replace"], ["assets", "remove"],
  ["templates", "list"], ["templates", "get"], ["templates", "save"], ["templates", "apply"], ["templates", "delete"],
  ["import", "start"], ["import", "preview"], ["import", "read"], ["import", "commit"], ["export"], ["render"], ["preview"],
  ["jobs", "status"], ["jobs", "cancel"], ["jobs", "artifact"],
  ["history", "list"], ["history", "get"], ["history", "snapshot"], ["history", "diff"], ["history", "restore"],
  ["mcp", "serve"],
]

const GLOBAL_FLAGS = ["json", "root"] as const

const COMMAND_FLAGS: Readonly<Record<string, readonly string[]>> = Object.fromEntries(
  Object.entries({
    guide: ["topic"],
    capabilities: ["target-kind"],
    doctor: [],
    setup: ["no-skill", "skills-only"],
    update: ["check"],
    version: [],
    "connect codex": ["remove", "check"],
    "connect claude": ["remove", "check", "no-skill"],
    open: ["target", "no-launch"],
    telemetry: [],
    "telemetry on": [],
    "telemetry off": [],
    "operation receipt": ["target", "operation-id"],
    "fonts list": [],
    "presets list": [],
    "presets apply": ["target", "preset", "operation-id", "file-digest"],
    "styles list": [],
    "styles apply": ["target", "style", "operation-id", "file-digest"],
    "formats list": [],
    "schemas get": ["node-type"],
    "documents list": ["query", "cursor", "limit", "include-trashed"],
    "documents get": ["target", "offset", "limit", "max-bytes", "revision", "format"],
    "documents create": ["from", "out", "title", "operation-id"],
    "documents rename": ["target", "title", "operation-id", "file-digest"],
    "documents duplicate": ["target", "operation-id", "file-digest"],
    "documents star": ["target", "starred", "operation-id", "file-digest"],
    "documents trash": ["target", "operation-id", "file-digest"],
    "documents restore": ["target", "operation-id", "file-digest"],
    "documents delete": ["target", "force", "operation-id", "file-digest"],
    "document read": ["target", "offset", "limit", "max-bytes", "format"],
    "document write": ["target", "markdown", "after", "before", "replace", "operation-id", "file-digest"],
    "document apply": ["target", "operations", "operation-id", "file-digest"],
    check: ["target", "against", "no-render"],
    "document diff": ["target", "from-snapshot", "to-snapshot"],
    "document undo": ["target", "steps", "operation-id", "file-digest"],
    "publishing get": ["target"],
    "publishing set": ["target", "publishing", "operation-id", "file-digest"],
    "variables get": ["target"],
    "variables set": ["target", "variables", "operation-id", "file-digest"],
    "bibliography import": ["target", "bibtex", "bibliography-id", "on-conflict", "operation-id", "file-digest"],
    "assets list": ["target", "cursor", "limit"],
    "assets read": ["target", "asset-id", "out", "overwrite"],
    "assets add": ["target", "source", "node-id", "mime-type", "file-name", "operation-id", "file-digest"],
    "assets replace": ["target", "source", "asset-id", "mime-type", "file-name", "operation-id", "file-digest"],
    "assets remove": ["target", "asset-id", "operation-id", "file-digest"],
    "templates list": ["query", "cursor", "limit"],
    "templates get": ["template-id"],
    "templates save": ["definition", "template-id", "expect-template-revision", "operation-id"],
    "templates apply": ["target", "template-id", "operation-id", "file-digest"],
    "templates delete": ["template-id", "operation-id", "expect-template-revision"],
    "import start": ["source", "mime-type", "target", "create-path"],
    "import preview": ["source", "mime-type", "target", "create-path"],
    "import read": ["review-id", "offset", "limit"],
    "import commit": ["review-id", "source-digest", "operation-id", "target", "create-path", "selected-items", "file-digest"],
    export: ["target", "format", "options", "pages", "ppi", "operation-id", "out", "wait", "timeout-ms", "overwrite"],
    render: ["target", "format", "options", "pages", "ppi", "operation-id", "out", "wait", "timeout-ms", "overwrite", "watch"],
    preview: ["target", "format", "options", "pages", "ppi", "operation-id", "out", "wait", "timeout-ms", "overwrite", "watch", "port", "no-launch"],
    "jobs status": ["job-id"],
    "jobs cancel": ["job-id"],
    "jobs artifact": ["artifact-id", "out", "overwrite"],
    "history list": ["target", "cursor", "limit"],
    "history get": ["target", "snapshot-id", "offset", "limit", "max-bytes"],
    "history snapshot": ["target", "reason", "operation-id", "file-digest"],
    "history diff": ["target", "from-snapshot", "to-snapshot"],
    "history restore": ["target", "snapshot-id", "version", "operation-id", "file-digest"],
    "mcp serve": ["state-directory", "tools", "no-editor"],
  }).map(([command, specific]) => [command, [...GLOBAL_FLAGS, ...specific]]),
)

const BOOLEAN_FLAGS = new Set([
  "json", "include-trashed", "starred", "force", "overwrite", "wait", "watch",
  "no-launch", "no-editor", "no-render", "no-skill", "skills-only", "remove", "check", "ok",
])

/** Help and parsing share this grammar, so documented flags cannot drift. */
/** Accepted so existing agent registrations keep starting, but no longer documented (`mcp serve --tools core`). */
const RETIRED_FLAGS = new Set(["tools"])

export function commandOptionGrammar(command: string): readonly { name: string; type: "boolean" | "value" }[] {
  return (COMMAND_FLAGS[command] ?? GLOBAL_FLAGS).filter((name) => !RETIRED_FLAGS.has(name)).map((name) => ({ name, type: BOOLEAN_FLAGS.has(name) ? "boolean" : "value" }))
}

export function parseArguments(argv: readonly string[], commandPaths = COMMAND_PATHS): ParsedArguments {
  const words: string[] = []
  const flags = new Map<string, string | true>()
  let optionsEnded = false

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (token === undefined) continue
    if (!optionsEnded && token === "--") {
      optionsEnded = true
      continue
    }
    if (!optionsEnded && token.startsWith("--")) {
      const equal = token.indexOf("=")
      const name = token.slice(2, equal < 0 ? undefined : equal)
      if (!name || !/^[a-z][a-z0-9-]*$/.test(name)) throw new CliInputError(`Invalid option '${token}'.`)
      if (flags.has(name)) throw new CliInputError(`Option '--${name}' may only be supplied once.`)
      if (equal >= 0) {
        const value = token.slice(equal + 1)
        if (!value) throw new CliInputError(`Option '--${name}' needs a value.`)
        flags.set(name, value)
      } else if (BOOLEAN_FLAGS.has(name)) {
        const value = argv[index + 1]
        if (value === "true" || value === "false") {
          flags.set(name, value)
          index += 1
        } else {
          flags.set(name, true)
        }
      } else {
        const value = argv[index + 1]
        if (value === undefined || value.startsWith("--")) throw new CliInputError(`Option '--${name}' needs a value.`)
        flags.set(name, value)
        index += 1
      }
      continue
    }
    words.push(token)
  }
  // Shells leave `~` alone inside quotes and after `--root=`, so expand it here.
  const root = flags.get("root")
  if (typeof root === "string") flags.set("root", expandHome(root))

  const command = [...commandPaths]
    .filter((candidate) => candidate.every((part, index) => words[index] === part))
    .sort((left, right) => right.length - left.length)[0]
  if (!command) throw new CliInputError(`Unknown command '${words.slice(0, 3).join(" ") || ""}'.`)
  const positional = words.slice(command.length)
  const commandName = command.join(" ")
  const allowedFlags = COMMAND_FLAGS[commandName]
  if (commandPaths === COMMAND_PATHS && !allowedFlags) {
    throw new CliInputError(`Command '${commandName}' has no registered argument grammar.`)
  }
  if (allowedFlags) {
    const allowed = new Set(allowedFlags)
    for (const name of flags.keys()) {
      if (!allowed.has(name)) throw new CliInputError(`Option '--${name}' is not supported by '${commandName}'.`)
      const value = flags.get(name)
      if (BOOLEAN_FLAGS.has(name) && typeof value === "string" && value !== "true" && value !== "false") {
        throw new CliInputError(`Option '--${name}' must be true or false.`)
      }
    }
    if (positional.length > 0) {
      throw new CliInputError(`Unexpected positional argument '${positional[0]}' for '${commandName}'. Use documented options instead.`)
    }
  }
  return { command, positional, flags }
}

function helpOptionIndices(argv: readonly string[]): number[] {
  const indices: number[] = []
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (token === undefined) continue
    if (token === "--") break
    if (token === "--help") {
      indices.push(index)
      continue
    }
    if (token.startsWith("--") && !token.includes("=")) {
      const name = token.slice(2)
      if (!BOOLEAN_FLAGS.has(name) && argv[index + 1] !== undefined && argv[index + 1] !== "--") index += 1
    }
  }
  return indices
}

/** Treat help as an option only before `--` and outside another option's value. */
export function hasHelpOption(argv: readonly string[]): boolean {
  return helpOptionIndices(argv).length > 0
}

export function stripHelpOptions(argv: readonly string[]): readonly string[] {
  const indices = new Set(helpOptionIndices(argv))
  return argv.filter((_, index) => !indices.has(index))
}

/** Preserve requested JSON output even when command parsing fails. */
export function requestsJson(argv: readonly string[]): boolean {
  let enabled = false
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (token === undefined) continue
    if (token === "--") break
    if (token === "--json") {
      const next = argv[index + 1]
      if (next === "true" || next === "false") {
        enabled = next === "true"
        index += 1
      } else {
        enabled = true
      }
    } else if (token.startsWith("--json=")) {
      enabled = token.slice("--json=".length) === "true"
    } else if (token.startsWith("--") && !token.includes("=")) {
      const name = token.slice(2)
      const next = argv[index + 1]
      if (name !== "help" && !BOOLEAN_FLAGS.has(name) && next !== undefined && next !== "--") index += 1
    }
  }
  return enabled
}

export function flagValue(args: ParsedArguments, name: string): string | undefined {
  const value = args.flags.get(name)
  return typeof value === "string" ? value : undefined
}

export function flagBoolean(args: ParsedArguments, name: string, fallback = false): boolean {
  const value = args.flags.get(name)
  if (value === undefined) return fallback
  if (value === true || value === "true") return true
  if (value === "false") return false
  throw new CliInputError(`Option '--${name}' must be true or false.`)
}

export function requiredFlag(args: ParsedArguments, name: string): string {
  const value = flagValue(args, name)
  if (value === undefined || !value.trim()) throw new CliInputError(`Missing required option '--${name}'.`)
  return value
}

export function numericFlag(args: ParsedArguments, name: string, fallback: number, bounds: { min: number; max: number }): number {
  const value = flagValue(args, name)
  if (value === undefined) return fallback
  const number = Number(value)
  if (!Number.isSafeInteger(number) || number < bounds.min || number > bounds.max) {
    throw new CliInputError(`Option '--${name}' must be an integer between ${bounds.min} and ${bounds.max}.`)
  }
  return number
}

export function requiredPositional(args: ParsedArguments, index: number, label: string): string {
  const value = args.positional[index]
  if (!value) throw new CliInputError(`Missing ${label}.`)
  return value
}

export class CliInputError extends Error {
  readonly code = "INVALID_INPUT" as const
  constructor(message: string) {
    super(message)
    this.name = "CliInputError"
  }
}

export function expandHome(value: string): string {
  if (value === "~") return homedir()
  if (value.startsWith("~/") || value.startsWith("~\\")) return join(homedir(), value.slice(2))
  return value
}

export function resolveCliPath(value: string): string {
  return resolve(expandHome(value))
}
