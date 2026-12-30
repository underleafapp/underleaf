/**
 * The local editor can hand a request to a coding agent installed on this
 * computer (Claude, Codex, Antigravity or OpenCode). The agent edits the open file through the
 * Underleaf MCP server, and the editor shows its writes as they land. This is
 * the wire format between the editor page and the app's engine.
 */
export const LOCAL_AGENT_IDS = ["claude", "codex", "antigravity", "opencode"] as const
export type LocalAgentId = (typeof LOCAL_AGENT_IDS)[number]

export const LOCAL_AGENT_NAMES: Readonly<Record<LocalAgentId, string>> = {
  claude: "Claude",
  codex: "Codex",
  antigravity: "Antigravity",
  opencode: "OpenCode",
}

/** One entry in the Agent panel's model or thinking menu. */
export interface LocalAgentChoice {
  id: string
  label: string
  description: string
  /** The header it is listed under when the agent has several providers (OpenCode). */
  group?: string
}

/** A model the agent offers, read from the agent's own setup on this computer. */
export interface LocalAgentModel extends LocalAgentChoice {
  /** The thinking levels this model takes (Claude, Codex, and the agents that report them). */
  efforts?: readonly LocalAgentChoice[]
}

/** Passes nothing, so the agent uses its own setting. Always the first model and effort listed. */
export const LOCAL_AGENT_DEFAULT_MODEL = "default"

/** The shape of a model or effort id; the server only passes on one the agent lists. */
export const LOCAL_AGENT_MODEL_ID = /^[A-Za-z0-9._:/#@+[\]-]{1,128}$/
export const LOCAL_AGENT_EFFORT_ID = /^[A-Za-z0-9._-]{1,32}$/

export const LOCAL_AGENT_PROMPT_MAX = 20_000
export const LOCAL_AGENT_SELECTION_MAX = 8_000

/** Files one message may carry. */
export const LOCAL_AGENT_ATTACHMENTS_MAX = 50
export interface LocalAgentRunRequest {
  agent: LocalAgentId
  /** The editor session of the open file. */
  sessionId: string
  prompt: string
  /** One of the agent's listed `models`; left out (or `default`) uses the agent's own setting. */
  model?: string
  /** One of the model's `efforts`; left out (or `default`) uses the agent's own setting. */
  effort?: string
  /** The agent's own conversation id from an earlier run's `session` event. */
  resume?: string
  /** What the person had selected when they asked. */
  selection?: { truncated?: boolean; text: string; blockIds: string[] }
  /** Files attached to the message, saved beside the document by the app (`agents_attach`). */
  attachments?: { path: string; name: string }[]
  /** Folders the person added to the document as its sources; the agent may read them. */
  sources?: string[]
}

export interface LocalAgentInfo {
  id: LocalAgentId
  name: string
  /** Whether its command was found on this computer. */
  available: boolean
  /** Whether it is signed in; absent when that can't be told. Only checked for an installed agent. */
  signedIn?: boolean
  /** What it can run, `default` first. */
  models: LocalAgentModel[]
}

/**
 * One line of a run's response stream (NDJSON). A run always ends with
 * exactly one `done`.
 */
export type LocalAgentEvent =
  /** The conversation id to send back as `resume` for a follow-up. */
  | { type: "session"; id: string }
  | { type: "text"; text: string; /** Continues the preceding text block instead of starting a new message. */ append?: boolean }
  /** A tool call started: `name` is the tool (e.g. `underleaf_apply`), `action` its action when it has one. */
  | { type: "tool"; id: string; name: string; action?: string }
  | { type: "tool-result"; id: string; ok: boolean; error?: string }
  | { type: "done"; ok: boolean; error?: string; cancelled?: boolean }

/** Setting an agent up from the app: install its command-line tool, or sign in to it. */
export type LocalAgentSetupAction = "install" | "login"

export interface LocalAgentSetupRequest {
  agent: LocalAgentId
  action: LocalAgentSetupAction
}

/** One line of a setup run's response stream (NDJSON). A run always ends with exactly one `done`. */
export type LocalAgentSetupEvent =
  /** A line the installer or sign-in printed. */
  | { type: "log"; text: string }
  /** A page the person must open to sign in (the CLI also tries to open it itself). */
  | { type: "link"; url: string }
  | { type: "done"; ok: boolean; error?: string }
