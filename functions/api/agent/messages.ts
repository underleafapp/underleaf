import type { AgentMessage, AgentMessagePart } from "./model-types"

// Attachment marker line appended by the chat input: "--- Image: <url> ---".
const IMAGE_REFERENCE_LINE_RE = /^---\s*image:[^\n]*\n?/gim

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined
}
export function stripImagesFromText(text: string): string {
  if (!text) return text
  let result = text
  if (result.includes("data:image/")) {
    result = result.replace(/data:image\/[a-zA-Z0-9+\/]+;base64,[a-zA-Z0-9+\/=]+/g, "[image base64 hidden]")
  }
  if (result.includes("---")) {
    result = result.replace(IMAGE_REFERENCE_LINE_RE, "")
  }
  return result
}

export function sanitizeMessages(messages: readonly AgentMessage[]): AgentMessage[] {
  return messages.map((msg) => {
    if (typeof msg.content === "string") {
      return { ...msg, content: stripImagesFromText(msg.content) }
    }

    if (Array.isArray(msg.content)) {
      if (msg.role === "user") {
        const textParts: string[] = []
        const imageParts: AgentMessagePart[] = []
        for (const part of msg.content) {
          if (part.type === "text" && typeof part.text === "string") {
            textParts.push(stripImagesFromText(part.text))
          } else if (part.type === "image" || part.type === "file") {
            textParts.push("[attachment]")
          } else if (part.type === "image_ref" || part.type === "image_data" || part.type === "file_ref" || part.type === "file_data") {
            // Keep structured image parts so multimodal providers can receive
            // the pixels. Persistence strips image_data back to image_ref.
            imageParts.push(part)
          }
        }
        return imageParts.length > 0
          ? { ...msg, content: [{ type: "text", text: textParts.join("\n") || "[empty message]" }, ...imageParts] }
          : { ...msg, content: textParts.join("\n") || "[empty message]" }
      }

      const filteredParts: AgentMessagePart[] = msg.content.map((part) => {
        if (part.type === "tool-result") {
          return {
            type: "tool-result",
            toolCallId: part.toolCallId || part.id || "",
            toolName: part.toolName || part.name || "unknown",
            output: part.output || {
              type: "json",
              value: part.result ?? part.response ?? null,
            },
          }
        }
        if (part.type === "tool-call") {
          return {
            type: "tool-call",
            toolCallId: part.toolCallId || part.id || "",
            toolName: part.toolName || part.name || "",
            input: part.input ?? part.args ?? {},
          }
        }
        if (part.type === "text") {
          return { type: "text", text: part.text || "" }
        }
        if (part.type === "reasoning") {
          return { type: "reasoning", text: part.text || "" }
        }
        return part
      })

      return { ...msg, content: filteredParts }
    }

    return msg
  })
}

/**
 * Build the small, stable summary used in the provider system prompt.  The
 * complete document is intentionally not copied into every model request:
 * document tools are the source of truth and can read the node(s) they need.
 * Text previews are useful for locating a node, but are bounded so a single
 * pasted code block cannot consume the turn context.
 */
export function buildDocumentManifest(content: unknown[], maxNodes = 500, previewChars = 180): string {
  if (!Array.isArray(content)) return "nodes=0"

  const textPreview = (value: unknown): string => {
    if (!value || typeof value !== "object") return ""
    const node = value as Record<string, unknown>
    const parts: string[] = []
    if (typeof node.text === "string") parts.push(node.text)
    if (Array.isArray(node.children)) {
      for (const child of node.children) {
        if (parts.join(" ").length >= previewChars) break
        parts.push(textPreview(child))
      }
    }
    return parts.join(" ").replace(/\s+/g, " ").trim().slice(0, previewChars)
  }

  const rows = content.slice(0, maxNodes).map((raw, index) => {
    const node = raw && typeof raw === "object" ? raw as Record<string, unknown> : {}
    const id = typeof node.id === "string" ? node.id : `missing-id-${index}`
    const type = typeof node.type === "string" ? node.type : "unknown"
    const children = Array.isArray(node.children) ? node.children.length : 0
    const preview = textPreview(node)
    return `${index + 1}. ${id} | ${type} | children=${children}${preview ? ` | ${preview}` : ""}`
  })
  if (content.length > maxNodes) rows.push(`... ${content.length - maxNodes} more top-level nodes (use readDocument with ids/ranges)`)
  return `nodes=${content.length}\n${rows.join("\n")}`
}

/**
 * Bound conversation history by serialized UTF-8 size while keeping assistant
 * tool calls together with all of their immediate tool results.  Splitting a
 * tool group produces provider-invalid history and is worse than dropping an
 * older turn. The newest user turn is always retained, even if its attachment
 * data is larger than the nominal budget.
 */
export function boundProviderMessages<T extends { role?: string; content?: unknown; turnId?: string }>(
  messages: T[],
  options: { maxBytes?: number; maxMessages?: number } = {},
): T[] {
  const maxBytes = options.maxBytes ?? 240_000
  const maxMessages = options.maxMessages ?? 60
  if (!Array.isArray(messages) || messages.length === 0) return []

  const sizeOf = (value: unknown): number => {
    try { return new TextEncoder().encode(JSON.stringify(value)).byteLength } catch { return Number.MAX_SAFE_INTEGER }
  }
  const units: T[][] = []
  for (let index = 0; index < messages.length;) {
    const message = messages[index]
    if (message?.role === "assistant" && Array.isArray(message.content) && (message.content as AgentMessagePart[]).some((part) => part.type === "tool-call")) {
      const unit = [message]
      let cursor = index + 1
      while (cursor < messages.length && messages[cursor]?.role === "tool") {
        unit.push(messages[cursor])
        cursor++
      }
      units.push(unit)
      index = cursor
    } else {
      units.push([message])
      index++
    }
  }

  const selected: T[][] = []
  let bytes = 0
  let count = 0
  // Preserve both the latest tool results and the request that authorized
  // this work. The newest unit is usually a tool group, not a user prompt.
  const latestTurnId = messages[messages.length - 1]?.turnId
  const latestUser = [...units].reverse().find((unit) => unit[0]?.role === "user")
  const initialUser = latestTurnId ? units.find((unit) => unit[0]?.role === "user" && unit[0]?.turnId === latestTurnId) : undefined
  for (const unit of [units[units.length - 1], initialUser, latestUser]) {
    if (!unit || selected.includes(unit)) continue
    selected.push(unit)
    bytes += sizeOf(unit)
    count += unit.length
  }
  for (let index = units.length - 2; index >= 0; index--) {
    const unit = units[index]
    if (selected.includes(unit)) continue
    if (count + unit.length > maxMessages) continue
    const unitBytes = sizeOf(unit)
    if (bytes + unitBytes > maxBytes) continue
    selected.push(unit)
    bytes += unitBytes
    count += unit.length
  }
  selected.sort((a, b) => messages.indexOf(a[0]) - messages.indexOf(b[0]))
  return selected.flat()
}

/**
 * Validates and repairs tool-call ordering in a message history so provider
 * APIs accept it. OpenAI/DeepSeek/Gemini reject histories where an assistant
 * message's tool_calls are not immediately followed by their tool results, and
 * reject orphan tool messages. Idempotent — returns a NEW array and never
 * mutates the input.
 *
 * Rules:
 * - A `tool` message is kept only if it responds to tool_calls from the most
 *   recent assistant tool-call message still awaiting results.
 * - An assistant message with tool-call parts is dropped (together with any of
 *   its partial results) unless every one of its tool_calls is answered before
 *   the next non-tool message or the end of the history.
 * - Tool-call parts without a usable id cannot be matched to a result, so both
 *   the call and any result referencing it are dropped.
 * - `text` / `reasoning` parts on kept assistant messages are preserved.
 */
export function repairToolCallOrdering(messages: readonly AgentMessage[]): AgentMessage[] {
  const out: AgentMessage[] = []
  let pending: {
    assistant: AgentMessage
    ids: Map<string, number>
    tools: AgentMessage[]
  } | null = null

  const flush = () => {
    if (!pending) return
    // Fully answered group — keep the assistant followed by its tool results.
    if (pending.ids.size === 0) {
      out.push(pending.assistant)
      for (const toolMsg of pending.tools) out.push(toolMsg)
    }
    // Otherwise some tool_calls were never answered — drop the whole group so
    // the history stays provider-valid.
    pending = null
  }

  for (const msg of messages) {
    if (!msg || typeof msg !== "object") {
      flush()
      out.push(msg)
      continue
    }

    // Tool message: keep only the parts that answer a pending tool_call.
    if (msg.role === "tool" && Array.isArray(msg.content)) {
      if (!pending) continue
      const kept: AgentMessagePart[] = []
      for (const part of msg.content) {
        if (part.type !== "tool-result") continue
        const id = part.toolCallId || part.id || ""
        const count = pending.ids.get(id)
        if (!count) continue
        if (count === 1) pending.ids.delete(id)
        else pending.ids.set(id, count - 1)
        kept.push(part)
      }
      if (kept.length > 0) {
        pending.tools.push(kept.length === msg.content.length ? msg : { ...msg, content: kept })
      }
      continue
    }

    // Assistant message with tool-call parts — start (or replace) a pending group.
    if (msg.role === "assistant" && Array.isArray(msg.content) &&
        msg.content.some((part) => part.type === "tool-call")) {
      flush()
      const ids = new Map<string, number>()
      const keptParts: AgentMessagePart[] = []
      for (const part of msg.content) {
        if (part.type !== "tool-call") {
          keptParts.push(part)
          continue
        }
        const id = part.toolCallId || part.id || ""
        if (!id) continue
        ids.set(id, (ids.get(id) || 0) + 1)
        keptParts.push(part)
      }
      if (ids.size > 0) {
        pending = {
          assistant: keptParts.length === msg.content.length ? msg : { ...msg, content: keptParts },
          ids,
          tools: [],
        }
      } else if (keptParts.length > 0) {
        // All tool-calls were dropped as unmatchable — keep the message only
        // if it still carries other content (text / reasoning).
        out.push(keptParts.length === msg.content.length ? msg : { ...msg, content: keptParts })
      }
      continue
    }

    // Any other message resolves the pending group.
    flush()
    out.push(msg)
  }

  flush()
  return out
}

export function extractTextFromContent(content: string | AgentMessagePart[] | unknown): string {
  if (typeof content === "string") return content
  if (Array.isArray(content)) {
    return content
      .filter((part): part is AgentMessagePart & { type: "text"; text: string } =>
        !!part && typeof part === "object" && part.type === "text" && typeof part.text === "string",
      )
      .map((part) => part.text)
      .join("")
  }
  return ""
}

export function compactPastDocument(messages: AgentMessage[], content?: unknown[]): AgentMessage[] {
  if (!Array.isArray(messages) || messages.length <= 6) return messages

  let recentStartIndex = Math.max(1, messages.length - 4)

  while (recentStartIndex > 1) {
    const msg = messages[recentStartIndex]
    const isToolMsg = msg.role === "tool" || (Array.isArray(msg.content) && msg.content.some((part) => part.type === "tool-result"))
    if (isToolMsg) {
      recentStartIndex--
    } else {
      break
    }
  }

  const firstMsg = messages[0]
  const recentMessages = messages.slice(recentStartIndex)
  const middleMessages = messages.slice(1, recentStartIndex)

  if (middleMessages.length === 0) return messages

  // Extract both user prompts AND what was accomplished (tool calls + results)
  const userPrompts: string[] = []
  const toolOutcomes: string[] = []

  for (const msg of middleMessages) {
    if (msg.role === "user") {
      const text = extractTextFromContent(msg.content).trim()
      if (text && !text.startsWith("SYSTEM")) {
        userPrompts.push(text.length > 200 ? text.slice(0, 200) + "..." : text)
      }
    }

    // Extract tool call outcomes from assistant messages
    if (msg.role === "assistant" && Array.isArray(msg.content)) {
      for (const part of msg.content) {
        if (part.type === "tool-call") {
          const tn = part.toolName || ""
          const args = asRecord(part.input) ?? asRecord(part.args) ?? {}
          let summary = ""
          if (tn === "insertNodes") summary = "Inserted Plate nodes"
          else if (tn === "replaceNode") summary = `Replaced node ${args.nodeId}`
          else if (tn === "removeNodes") summary = "Removed Plate nodes"
          else if (tn === "moveNodes") summary = "Moved Plate nodes"
          else if (tn === "setTitle") summary = `Set title to "${args.title}"`
          else if (tn === "setPublishing") summary = "Updated publishing settings"
          else if (tn === "askUser") summary = `Asked user: ${String(args.question || "").slice(0, 80)}`
          else if (tn === "complete") summary = "Completed document"
          if (summary) toolOutcomes.push(summary)
        }
      }
    }

    // Extract tool results (success/failure)
    if (msg.role === "tool" && Array.isArray(msg.content)) {
      for (const part of msg.content) {
        if (part.type === "tool-result") {
          const tn = part.toolName || ""
          const output = asRecord(part.output)
          const outputValue = output ? asRecord(output.value) : undefined
          const status = typeof outputValue?.status === "string" ? outputValue.status : "completed"
          if (status === "answered") toolOutcomes.push(`User answered question`)
        }
      }
    }
  }

  const contentHint = Array.isArray(content)
    ? ` Current Plate document has ${content.length} top-level node${content.length === 1 ? "" : "s"}; readDocument returns the current native value.`
    : ""

  const outcomeSummary = toolOutcomes.length > 0
    ? "\nPrevious actions taken: " + toolOutcomes.join("; ") + "."
    : ""

  const userPromptSummary = userPrompts.length > 0
    ? "Previous requests: [" + userPrompts.join("; ") + "]."
    : ""

  const summaryText =
    "SYSTEM CONTEXT COMPACTION: " + middleMessages.length + " past messages compacted. " +
    userPromptSummary + outcomeSummary +
    ". Current stable node IDs and types are available through readDocument." +
    contentHint

  return [firstMsg, { role: "user", content: summaryText }, ...recentMessages]
}

export function generateConversationTitle(userMessage?: string): string {
  if (!userMessage?.trim()) return "Untitled Chat"
  const lines = userMessage.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  const firstLine = lines[0] || ""
  if (!firstLine) return "Untitled Chat"
  const normalized = firstLine.replace(/\s+/g, " ").trim()
  return normalized.slice(0, 80) || "Untitled Chat"
}

export const extractCleanTitle = generateConversationTitle

export interface ChatMessageRecordV3 {
  userId: string
  id: string
  sessionId: string
  turnId: string
  sequence: number
  role: "user" | "assistant"
  displayKind: "text" | "activity" | "question" | "warning" | "error"
  content: string
  createdAt: number
}

export async function insertChatMessageV3(
  db: D1Database,
  message: {
    userId: string
    id: string
    sessionId: string
    turnId: string
    role: "user" | "assistant"
    displayKind?: "text" | "activity" | "question" | "warning" | "error"
    content: string | unknown
  },
): Promise<ChatMessageRecordV3> {
  const displayKind = message.displayKind ?? "text"
  const contentStr = typeof message.content === "string" ? message.content : JSON.stringify(message.content)
  const countRow = await db.prepare(
    "SELECT COALESCE(MAX(sequence), 0) AS max_seq FROM chat_messages_v3 WHERE user_id = ? AND session_id = ?",
  ).bind(message.userId, message.sessionId).first<{ max_seq?: number }>()
  const sequence = (countRow?.max_seq ?? 0) + 1

  await db.prepare(
    `INSERT INTO chat_messages_v3 (user_id, id, session_id, turn_id, sequence, role, display_kind, content, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, unixepoch())`,
  ).bind(
    message.userId,
    message.id,
    message.sessionId,
    message.turnId,
    sequence,
    message.role,
    displayKind,
    contentStr,
  ).run()

  return {
    userId: message.userId,
    id: message.id,
    sessionId: message.sessionId,
    turnId: message.turnId,
    sequence,
    role: message.role,
    displayKind,
    content: contentStr,
    createdAt: Date.now(),
  }
}

export async function getSessionVisibleMessagesV3(
  db: D1Database,
  userId: string,
  sessionId: string,
): Promise<Array<{
  id: string
  turnId: string
  sequence: number
  role: "user" | "assistant"
  displayKind: "text" | "activity" | "question" | "warning" | "error"
  content: string
  createdAt: number
}>> {
  const rows = await db.prepare(
    `SELECT id, turn_id, sequence, role, display_kind, content, created_at
     FROM chat_messages_v3
     WHERE user_id = ? AND session_id = ?
     ORDER BY sequence ASC`,
  ).bind(userId, sessionId).all<Record<string, unknown>>()

  return (rows.results ?? []).map((row) => ({
    id: String(row.id),
    turnId: String(row.turn_id),
    sequence: Number(row.sequence),
    role: row.role === "assistant" ? "assistant" : "user",
    displayKind: row.display_kind === "activity" || row.display_kind === "question" || row.display_kind === "warning" || row.display_kind === "error"
      ? row.display_kind
      : "text",
    content: String(row.content ?? ""),
    createdAt: Number(row.created_at ?? 0) * 1000,
  }))
}

export function generateAccomplishmentSummary(session: { messages?: AgentMessage[]; title?: string }): string {
  const actions: string[] = []
  const seenActions = new Set<string>()

  function addAction(action: string) {
    if (!seenActions.has(action)) {
      seenActions.add(action)
      actions.push(action)
    }
  }

  for (const msg of session.messages || []) {
    const parts = Array.isArray(msg.content) ? msg.content : []
    for (const part of parts) {
      const isTool = part.type === "tool-call" || part.type === "tool_call" || Boolean(part.toolName)
      if (isTool) {
        const toolName = part.toolName || part.name
        const args = asRecord(part.args) ?? asRecord(part.input) ?? {}

        if (toolName === "insertNodes") {
          addAction("Inserted document nodes")
        } else if (toolName === "replaceNode") {
          addAction("Replaced document content")
        } else if (toolName === "moveNodes") {
          addAction("Moved document nodes")
        } else if (toolName === "removeNodes") {
          addAction("Removed document nodes")
        } else if (toolName === "setTitle") {
          addAction("Set document title")
        } else if (toolName === "setPublishing") {
          addAction("Updated publishing settings")
        }
      }
    }
  }

  if (actions.length > 0) {
    if (actions.length === 1) return actions[0]
    if (actions.length === 2) return `${actions[0]} & ${actions[1].toLowerCase()}`
    return `${actions[0]}, ${actions[1].toLowerCase()} & ${actions.length - 2} more`
  }

  const lastUserMsg = [...(session.messages || [])].reverse().find(m => {
    if (m?.role !== "user") return false
    const text = extractTextFromContent(m.content)
    return Boolean(text) && !text.startsWith("SYSTEM")
  })
  if (lastUserMsg) {
    const text = extractTextFromContent(lastUserMsg.content)
    if (text) return extractCleanTitle(text)
  }

  return session.title || "Untitled Chat"
}

function lastMessageWasAskUser(messages?: AgentMessage[]): boolean {
  if (!messages || messages.length === 0) return false
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i]
    if (msg?.role === "assistant") {
      if (Array.isArray(msg.content)) {
        return msg.content.some(
          (part) =>
            part.type === "tool-call" &&
            (part.toolName === "askUser")
        )
      }
      return false
    }
  }
  return false
}

export function classifyTask(
  message?: string,
  nodeCount?: number,
  pastMessages?: AgentMessage[]
): "simple" | "complex" | "approval" {
  if (!message) return "complex"
  const trimmed = message.trim().toLowerCase()

  const shortApprovals = ["do it", "do this", "yes", "proceed", "go ahead", "make changes", "apply", "sure", "ok", "okay"]
  if (shortApprovals.some(a => trimmed.includes(a)) && lastMessageWasAskUser(pastMessages)) {
    return "approval"
  }

  if (/why (did|does|would|is).*(stop|not|break|fail|hang|freeze|ignore)/i.test(trimmed) ||
      /you (didn'?t|did not|stopped|broke|failed|ignored)/i.test(trimmed)) {
    return "complex"
  }

  const isGreetingOrGeneralQA = (text: string): boolean => {
    const greetings = ["hi", "hello", "hey", "yo", "hallo", "good morning", "good afternoon", "good evening", "howdy", "what's up", "sup", "help", "thanks", "thank you"]
    if (greetings.includes(text) || greetings.some(g => text.startsWith(g + " ") || text.startsWith(g + "!") || text.startsWith(g + "."))) {
      return true
    }
    const isQuestion = text.endsWith("?") || text.startsWith("what is") || text.startsWith("explain ") || text.startsWith("why ") || text.startsWith("how does")
    const hasActionVerb = /\b(add|create|write|generate|make|insert|delete|remove|change|update|fix|format|reorder|move|rewrite)\b/i.test(text)
    return isQuestion && !hasActionVerb
  }

  if (isGreetingOrGeneralQA(trimmed) && trimmed.length < 150) {
    return "simple"
  }

  const actionPattern = /\b(add|adding|insert|inserting|create|creating|write|writing|generate|generating|make|making|build|building|update|updating|change|changing|edit|editing|fix|fixing|typo|spelling|grammar|rename|renaming|reorder|reordering|move|moving|delete|deleting|remove|removing|capitalize|capitalizing|format|formatting|rewrite|rewriting|organize|organizing|replace|replacing|style|styling|clean|cleaning|structure|structuring|improve|improving|enhance|enhancing|redo|redoing|rework|reworking|expand|expanding|extend|extending|refine|refining|polish|polishing|restructure|restructuring|redesign|redesigning|reorganize|reorganizing|revise|revising|shorten|shortening|proofread|elaborate|continue|section|heading|title|code|table|chart|toc|appendix|math|equation|callout|definition|quote|margin|font|header|footer|assignment|report|essay|paper|lab report|thesis|resume)\b/i

  if (actionPattern.test(trimmed)) {
    return "complex"
  }

  if (trimmed.includes("data:image/") || trimmed.includes("[image") || trimmed.includes("[file") || trimmed.includes("attachment")) {
    return "complex"
  }

  if (shortApprovals.some(a => trimmed.includes(a))) {
    return "complex"
  }

  if (trimmed.length > 80) return "complex"

  // Context-aware: short follow-ups after a document-editing turn are usually
  // continuation requests ("more details", "shorter", "the second section"),
  // not small talk. Route them into document processing.
  if (!isGreetingOrGeneralQA(trimmed) && hasPriorDocEdits(pastMessages)) {
    return "complex"
  }

  return "simple"
}

function hasPriorDocEdits(messages?: AgentMessage[]): boolean {
  if (!Array.isArray(messages)) return false
  const editingTools = new Set([
    "insertNodes", "replaceNode", "removeNodes", "moveNodes", "setTitle", "setPublishing",
  ])
  for (const msg of messages) {
    if (!msg || msg.role !== "assistant" || !Array.isArray(msg.content)) continue
    for (const part of msg.content) {
      if (part.type === "tool-call" && editingTools.has(part.toolName ?? "")) {
        return true
      }
    }
  }
  return false
}
