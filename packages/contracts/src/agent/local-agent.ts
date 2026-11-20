import { z } from "zod"

/**
 * The local editor can hand a request to a coding agent installed on this
 * computer (Claude Code or Codex). The agent edits the open file through the
 * Underleaf MCP server, and the editor shows its writes as they land. This is
 * the wire format between the editor page and the local editor server.
 */
export const LOCAL_AGENT_IDS = ["claude", "codex"] as const
export type LocalAgentId = (typeof LOCAL_AGENT_IDS)[number]

export const LOCAL_AGENT_NAMES: Readonly<Record<LocalAgentId, string>> = {
  claude: "Claude Code",
  codex: "Codex",
}

export const LOCAL_AGENT_PROMPT_MAX = 20_000
export const LOCAL_AGENT_SELECTION_MAX = 8_000

export const LOCAL_AGENT_RUN_REQUEST_SCHEMA = z.object({
  agent: z.enum(LOCAL_AGENT_IDS),
  /** The editor session of the open file. */
  sessionId: z.uuid(),
  prompt: z.string().trim().min(1).max(LOCAL_AGENT_PROMPT_MAX),
  /** The agent's own conversation id from an earlier run's `session` event. */
  resume: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/).optional(),
  /** What the person had selected when they asked. */
  selection: z.object({
    text: z.string().max(LOCAL_AGENT_SELECTION_MAX),
    blockIds: z.array(z.string().min(1).max(128)).max(50),
  }).strict().optional(),
}).strict()
export type LocalAgentRunRequest = z.infer<typeof LOCAL_AGENT_RUN_REQUEST_SCHEMA>

export interface LocalAgentInfo {
  id: LocalAgentId
  name: string
  /** Whether its command was found on this computer. */
  available: boolean
}

/**
 * One line of a run's response stream (NDJSON). A run always ends with
 * exactly one `done`.
 */
export type LocalAgentEvent =
  /** The conversation id to send back as `resume` for a follow-up. */
  | { type: "session"; id: string }
  | { type: "text"; text: string }
  /** A tool call started: `name` is the tool (e.g. `underleaf_apply`), `action` its action when it has one. */
  | { type: "tool"; id: string; name: string; action?: string }
  | { type: "tool-result"; id: string; ok: boolean; error?: string }
  | { type: "done"; ok: boolean; error?: string; cancelled?: boolean }
