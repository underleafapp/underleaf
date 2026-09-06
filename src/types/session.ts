export interface Session {
  id: string
  messages: SessionMessage[]
  content: unknown[]
  title: string
  publishing: Record<string, unknown>
  status: "active" | "waiting" | "complete"
  updatedAt: number
}

export interface SessionMessage {
  role: "user" | "assistant" | "tool"
  content: string | SessionMessagePart[]
}

export type SessionMessagePart =
  | { type: "text"; text: string }
  | { type: "tool-call"; toolName: string; args?: Record<string, unknown>; result?: unknown }
  | { type: "tool-result"; toolName: string; result: unknown }

export interface SessionListItem {
  id: string
  title: string
  updatedAt: number
  draftId?: string
}
