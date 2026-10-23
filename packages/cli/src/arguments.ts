import { resolve } from "node:path"

export interface ParsedArguments {
  command: readonly string[]
  positional: readonly string[]
  flags: ReadonlyMap<string, string | true>
}

export const COMMAND_PATHS: readonly (readonly string[])[] = [
  ["capabilities"], ["doctor"], ["connect", "codex"], ["open"], ["operation", "receipt"],
  ["auth", "login"], ["auth", "status"], ["auth", "logout"],
  ["auth", "complete"], ["auth", "cancel"],
  ["profiles", "list"], ["profiles", "use"], ["account", "overview"],
  ["fonts", "list"], ["presets", "list"], ["presets", "apply"], ["formats", "list"], ["schemas", "get"],
  ["documents", "list"], ["documents", "get"], ["documents", "create"], ["documents", "rename"], ["documents", "duplicate"], ["documents", "star"], ["documents", "trash"], ["documents", "restore"], ["documents", "delete"],
  ["document", "read"], ["document", "apply"], ["document", "diff"], ["document", "undo"],
  ["publishing", "get"], ["publishing", "set"], ["variables", "get"], ["variables", "set"],
  ["assets", "list"], ["assets", "read"], ["assets", "add"], ["assets", "replace"], ["assets", "remove"],
  ["templates", "list"], ["templates", "get"], ["templates", "save"], ["templates", "apply"], ["templates", "delete"], ["templates", "publish"], ["templates", "upvote"],
  ["import", "start"], ["import", "preview"], ["import", "read"], ["import", "commit"], ["export"], ["render"], ["preview"],
  ["jobs", "status"], ["jobs", "cancel"], ["jobs", "artifact"],
  ["history", "list"], ["history", "get"], ["history", "snapshot"], ["history", "diff"], ["history", "restore"],
  ["sync", "status"], ["sync", "pull"], ["sync", "push"], ["sync", "resolve"], ["pull"], ["push"],
  ["ai", "run"], ["ai", "status"], ["ai", "steer"], ["ai", "cancel"], ["sessions", "list"], ["sessions", "get"], ["sessions", "export"],
  ["ai", "get-turn"], ["ai", "answer"], ["ai", "resume"], ["ai", "apply"],
  ["mcp", "serve"],
]

const GLOBAL_FLAGS = ["json", "root"] as const

const COMMAND_FLAGS: Readonly<Record<string, readonly string[]>> = Object.fromEntries(
  Object.entries({
    capabilities: ["target-kind"],
    doctor: [],
    "connect codex": ["remove", "check", "live"],
    open: ["target", "profile", "no-launch"],
    "operation receipt": ["target", "profile", "operation-id"],
    "auth login": ["login-id", "profile", "api-url", "scopes", "client-name", "no-wait"],
    "auth status": ["profile"],
    "auth logout": ["profile"],
    "auth complete": ["login-id"],
    "auth cancel": ["login-id"],
    "profiles list": [],
    "profiles use": ["profile"],
    "account overview": ["profile"],
    "fonts list": [],
    "presets list": [],
    "presets apply": ["target", "profile", "preset", "operation-id", "expect-revision", "expect-version", "file-digest"],
    "formats list": [],
    "schemas get": ["node-type"],
    "documents list": ["profile", "query", "cursor", "limit", "include-trashed"],
    "documents get": ["target", "profile", "offset", "limit", "max-bytes", "revision"],
    "documents create": ["from", "profile", "out", "title", "operation-id"],
    "documents rename": ["target", "profile", "title", "operation-id", "expect-revision", "expect-version", "file-digest"],
    "documents duplicate": ["target", "profile", "operation-id", "expect-revision", "expect-version", "file-digest"],
    "documents star": ["target", "profile", "starred", "operation-id", "expect-revision", "expect-version", "file-digest"],
    "documents trash": ["target", "profile", "operation-id", "expect-revision", "expect-version", "file-digest"],
    "documents restore": ["target", "profile", "operation-id", "expect-revision", "expect-version", "file-digest"],
    "documents delete": ["target", "profile", "force", "operation-id", "expect-revision", "expect-version", "file-digest"],
    "document read": ["target", "profile", "offset", "limit", "max-bytes"],
    "document apply": ["target", "profile", "operations", "operation-id", "expect-revision", "expect-version", "file-digest"],
    "document diff": ["target", "profile", "from-snapshot", "to-snapshot"],
    "document undo": ["target", "profile", "operation-id", "expect-revision", "expect-version", "file-digest"],
    "publishing get": ["target", "profile"],
    "publishing set": ["target", "profile", "publishing", "operation-id", "expect-revision", "expect-version", "file-digest"],
    "variables get": ["target", "profile"],
    "variables set": ["target", "profile", "variables", "operation-id", "expect-revision", "expect-version", "file-digest"],
    "assets list": ["target", "profile", "cursor", "limit"],
    "assets read": ["target", "profile", "asset-id", "out", "overwrite"],
    "assets add": ["target", "profile", "source", "node-id", "mime-type", "file-name", "operation-id", "expect-revision", "expect-version", "file-digest"],
    "assets replace": ["target", "profile", "source", "asset-id", "mime-type", "file-name", "operation-id", "expect-revision", "expect-version", "file-digest"],
    "assets remove": ["target", "profile", "asset-id", "operation-id", "expect-revision", "expect-version", "file-digest"],
    "templates list": ["profile", "query", "cursor", "limit"],
    "templates get": ["profile", "template-id"],
    "templates save": ["profile", "definition", "template-id", "expect-template-revision", "operation-id"],
    "templates apply": ["target", "profile", "template-profile", "template-id", "operation-id", "expect-revision", "expect-version", "file-digest"],
    "templates delete": ["profile", "template-id", "operation-id", "expect-template-revision"],
    "templates publish": ["profile", "template-id", "operation-id", "expect-template-revision"],
    "templates upvote": ["profile", "template-id", "operation-id"],
    "import start": ["source", "mime-type", "target", "profile", "create-path", "create-profile"],
    "import preview": ["source", "mime-type", "target", "profile", "create-path", "create-profile"],
    "import read": ["review-id", "offset", "limit"],
    "import commit": ["review-id", "source-digest", "operation-id", "target", "profile", "create-path", "create-profile", "selected-items", "expect-revision", "expect-version", "file-digest"],
    export: ["target", "profile", "format", "options", "pages", "ppi", "operation-id", "out", "wait", "timeout-ms", "overwrite"],
    render: ["target", "profile", "format", "options", "pages", "ppi", "operation-id", "out", "wait", "timeout-ms", "overwrite"],
    preview: ["target", "profile", "format", "options", "pages", "ppi", "operation-id", "out", "wait", "timeout-ms", "overwrite"],
    "jobs status": ["job-id"],
    "jobs cancel": ["job-id"],
    "jobs artifact": ["artifact-id", "out", "overwrite"],
    "history list": ["target", "profile", "cursor", "limit"],
    "history get": ["target", "profile", "snapshot-id", "offset", "limit", "max-bytes"],
    "history snapshot": ["target", "profile", "reason", "operation-id", "expect-revision", "expect-version", "file-digest"],
    "history diff": ["target", "profile", "from-snapshot", "to-snapshot"],
    "history restore": ["target", "profile", "snapshot-id", "operation-id", "expect-revision", "expect-version", "file-digest"],
    "sync status": ["local-target", "cloud-target", "profile"],
    "sync pull": ["cloud-target", "profile", "out", "operation-id", "overwrite"],
    "sync push": ["local-target", "cloud-target", "profile", "create", "operation-id", "expect-revision", "expect-version", "file-digest", "expected-local-digest"],
    "sync resolve": ["local-target", "cloud-target", "profile", "resolution", "operation-id", "expect-revision", "expect-version", "file-digest", "expected-local-digest"],
    pull: ["cloud-target", "profile", "out", "operation-id", "overwrite"],
    push: ["local-target", "cloud-target", "profile", "create", "operation-id", "expect-revision", "expect-version", "file-digest", "expected-local-digest"],
    "ai run": ["target", "profile", "operation-id", "prompt", "session-id", "options"],
    "ai get-turn": ["profile", "session-id", "turn-id", "cursor", "limit"],
    "ai answer": ["profile", "session-id", "turn-id", "resume-handle", "question-id", "answer"],
    "ai resume": ["profile", "session-id", "turn-id", "resume-handle", "resume-type", "ok", "diagnostics"],
    "ai apply": ["target", "profile", "session-id", "turn-id", "operation-id", "expect-revision", "expect-version", "file-digest"],
    "ai status": ["profile", "session-id", "cursor", "limit"],
    "ai steer": ["profile", "session-id", "message", "operation-id"],
    "ai cancel": ["profile", "session-id"],
    "sessions list": ["profile", "cursor", "limit"],
    "sessions get": ["profile", "session-id", "cursor", "limit"],
    "sessions export": ["profile", "session-id", "cursor", "limit", "max-bytes", "out", "overwrite"],
    "mcp serve": ["state-directory", "live"],
  }).map(([command, specific]) => [command, [...GLOBAL_FLAGS, ...specific]]),
)

const BOOLEAN_FLAGS = new Set([
  "json", "include-trashed", "starred", "force", "overwrite", "wait", "create",
  "no-wait", "no-launch", "remove", "check", "live", "ok",
])

/** Help and parsing share this grammar, so documented flags cannot drift. */
export function commandOptionGrammar(command: string): readonly { name: string; type: "boolean" | "value" }[] {
  return (COMMAND_FLAGS[command] ?? GLOBAL_FLAGS).map((name) => ({ name, type: BOOLEAN_FLAGS.has(name) ? "boolean" : "value" }))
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

export function resolveCliPath(value: string): string {
  return resolve(value)
}
