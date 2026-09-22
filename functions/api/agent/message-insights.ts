import type { AgentMessage, AgentMessagePart } from "./model-types"

const UNTITLED_CHAT = "Untitled Chat"
const SHORT_APPROVALS = ["do it", "do this", "yes", "proceed", "go ahead", "make changes", "apply", "sure", "ok", "okay"]
const GREETINGS = new Set([
  "hi", "hello", "hey", "yo", "hallo", "good morning", "good afternoon", "good evening",
  "howdy", "what's up", "sup", "help", "thanks", "thank you",
])
const EDITING_TOOLS = new Set([
  "insertNodes", "replaceNode", "removeNodes", "moveNodes", "setTitle", "setPublishing",
])
const ACCOMPLISHMENT_ACTIONS: Readonly<Record<string, string>> = {
  insertNodes: "Inserted document nodes",
  replaceNode: "Replaced document content",
  moveNodes: "Moved document nodes",
  removeNodes: "Removed document nodes",
  setTitle: "Set document title",
  setPublishing: "Updated publishing settings",
}
const FAILURE_DIAGNOSTIC_PATTERN = /why (did|does|would|is).*(stop|not|break|fail|hang|freeze|ignore)|you (didn'?t|did not|stopped|broke|failed|ignored)/i
const QUESTION_ACTION_PATTERN = /\b(add|create|write|generate|make|insert|delete|remove|change|update|fix|format|reorder|move|rewrite)\b/i
const ACTION_PATTERN = /\b(add|adding|insert|inserting|create|creating|write|writing|generate|generating|make|making|build|building|update|updating|change|changing|edit|editing|fix|fixing|typo|spelling|grammar|rename|renaming|reorder|reordering|move|moving|delete|deleting|remove|removing|capitalize|capitalizing|format|formatting|rewrite|rewriting|organize|organizing|replace|replacing|style|styling|clean|cleaning|structure|structuring|improve|improving|enhance|enhancing|redo|redoing|rework|reworking|expand|expanding|extend|extending|refine|refining|polish|polishing|restructure|restructuring|redesign|redesigning|reorganize|reorganizing|revise|revising|shorten|shortening|proofread|elaborate|continue|section|heading|title|code|table|chart|toc|appendix|math|equation|callout|definition|quote|margin|font|header|footer|assignment|report|essay|paper|lab report|thesis|resume)\b/i

export function extractTextFromContent(content: string | AgentMessagePart[] | unknown): string {
  if (typeof content === "string") return content
  if (!Array.isArray(content)) return ""
  return content
    .filter((part): part is AgentMessagePart & { type: "text"; text: string } =>
      !!part && typeof part === "object" && part.type === "text" && typeof part.text === "string",
    )
    .map((part) => part.text)
    .join("")
}

export function generateConversationTitle(userMessage?: string): string {
  if (!userMessage?.trim()) return UNTITLED_CHAT
  const firstLine = userMessage.split(/\r?\n/).find((line) => line.trim())?.trim() ?? ""
  return firstLine.replace(/\s+/g, " ").trim().slice(0, 80) || UNTITLED_CHAT
}

export const extractCleanTitle = generateConversationTitle

function toolName(part: AgentMessagePart): string | undefined {
  return part.toolName || part.name
}

export function generateAccomplishmentSummary(session: { messages?: AgentMessage[]; title?: string }): string {
  const actions: string[] = []
  const seenActions = new Set<string>()
  for (const message of session.messages ?? []) {
    if (!Array.isArray(message.content)) continue
    for (const part of message.content) {
      if (part.type !== "tool-call" && part.type !== "tool_call" && !part.toolName) continue
      const name = toolName(part)
      const action = name && Object.hasOwn(ACCOMPLISHMENT_ACTIONS, name)
        ? ACCOMPLISHMENT_ACTIONS[name]
        : undefined
      if (action && !seenActions.has(action)) {
        seenActions.add(action)
        actions.push(action)
      }
    }
  }
  if (actions.length === 1) return actions[0]
  if (actions.length === 2) return `${actions[0]} & ${actions[1].toLowerCase()}`
  if (actions.length > 2) return `${actions[0]}, ${actions[1].toLowerCase()} & ${actions.length - 2} more`

  const lastUserMessage = [...(session.messages ?? [])].reverse().find((message) => {
    const text = message?.role === "user" ? extractTextFromContent(message.content) : ""
    return !!text && !text.startsWith("SYSTEM")
  })
  const text = lastUserMessage ? extractTextFromContent(lastUserMessage.content) : ""
  return text ? generateConversationTitle(text) : session.title || UNTITLED_CHAT
}

function lastMessageWasAskUser(messages?: AgentMessage[]): boolean {
  if (!messages?.length) return false
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index]
    if (message?.role !== "assistant") continue
    return Array.isArray(message.content)
      && message.content.some((part) => part.type === "tool-call" && part.toolName === "askUser")
  }
  return false
}

function isGreetingOrGeneralQuestion(text: string): boolean {
  if (
    GREETINGS.has(text)
    || [...GREETINGS].some((greeting) => text.startsWith(`${greeting} `) || text.startsWith(`${greeting}!`) || text.startsWith(`${greeting}.`))
  ) return true
  const isQuestion = text.endsWith("?")
    || text.startsWith("what is")
    || text.startsWith("explain ")
    || text.startsWith("why ")
    || text.startsWith("how does")
  return isQuestion && !QUESTION_ACTION_PATTERN.test(text)
}

function hasPriorDocumentEdits(messages?: AgentMessage[]): boolean {
  if (!Array.isArray(messages)) return false
  return messages.some((message) => message?.role === "assistant"
    && Array.isArray(message.content)
    && message.content.some((part) => part.type === "tool-call" && EDITING_TOOLS.has(part.toolName ?? "")))
}

export function classifyTask(
  message?: string,
  _nodeCount?: number,
  pastMessages?: AgentMessage[],
): "simple" | "complex" | "approval" {
  if (!message) return "complex"
  const text = message.trim().toLowerCase()
  const isApproval = SHORT_APPROVALS.some((approval) => text.includes(approval))
  if (isApproval && lastMessageWasAskUser(pastMessages)) return "approval"
  if (FAILURE_DIAGNOSTIC_PATTERN.test(text)) return "complex"
  if (isGreetingOrGeneralQuestion(text) && text.length < 150) return "simple"
  if (ACTION_PATTERN.test(text)) return "complex"
  if (text.includes("data:image/") || text.includes("[image") || text.includes("[file") || text.includes("attachment")) return "complex"
  if (isApproval || text.length > 80) return "complex"
  return !isGreetingOrGeneralQuestion(text) && hasPriorDocumentEdits(pastMessages) ? "complex" : "simple"
}
