import type { CanonicalAttachment } from "../../../src/types/agent-protocol"
import { buildDocumentManifest } from "./messages"
import type { AgentMessage, AgentMessagePart, AgentToolCall } from "./model-types"
import { SYSTEM_PROMPT } from "./prompts"
import type { StagedSnapshotPayload } from "./artifact-store"

const ATTACHMENT_NODE_EXAMPLE = '{ "id": "<unique-id>", "type": "img", "url": "<attachment-url>", "caption": "<optional-caption>", "children": [{ "text": "" }] }'

function attachmentName(attachment: CanonicalAttachment): string {
  return attachment.filename || "attachment"
}

function attachmentPromptList(attachments: readonly CanonicalAttachment[]): string {
  return attachments
    .map((attachment, index) => `[Attachment ${index + 1}: "${attachmentName(attachment)}", Type: ${attachment.contentType}, URL: "${attachment.url}"]`)
    .join("\n")
}

function attachmentSystemContext(attachments: readonly CanonicalAttachment[]): string {
  if (attachments.length === 0) return ""
  const rows = attachments
    .map((attachment) => `- "${attachmentName(attachment)}" (${attachment.contentType}): url="${attachment.url}"`)
    .join("\n")
  return `\n\nATTACHMENTS AVAILABLE IN THIS TURN:\n${rows}\nYou can inspect these attachments and insert them into the document as 'img' nodes using insertNodes:\n${ATTACHMENT_NODE_EXAMPLE}`
}

function userPromptText(prompt: string, attachments: readonly CanonicalAttachment[]): string {
  if (attachments.length === 0) return prompt
  const attachmentText = `Attached files for this turn:\n${attachmentPromptList(attachments)}`
  return prompt ? `${prompt}\n\n${attachmentText}` : attachmentText
}

function attachmentParts(attachments: readonly CanonicalAttachment[]): AgentMessagePart[] {
  return attachments.map((attachment) => ({
    type: attachment.contentType.startsWith("image/") ? "image_ref" : "file_ref",
    url: attachment.url,
    contentType: attachment.contentType,
    filename: attachment.filename,
  }))
}

export function createUserProviderMessage(
  turnId: string,
  prompt = "",
  attachments: readonly CanonicalAttachment[] = [],
): AgentMessage {
  const text = userPromptText(prompt, attachments)
  const parts: AgentMessagePart[] = [
    ...(text ? [{ type: "text", text }] : []),
    ...attachmentParts(attachments),
  ]
  const content = parts.length === 1 && parts[0].type === "text" ? parts[0].text ?? "" : parts
  return { id: crypto.randomUUID(), turnId, role: "user", content, createdAt: Date.now() }
}

export function buildAgentSystemPrompt(
  snapshot: Pick<StagedSnapshotPayload, "content" | "title" | "publishing" | "variables">,
  attachments: readonly CanonicalAttachment[] = [],
): string {
  return `${SYSTEM_PROMPT}${attachmentSystemContext(attachments)}\n\nCURRENT DOCUMENT MANIFEST (use readDocument with stable IDs for complete nodes):\n${buildDocumentManifest(snapshot.content)}\n\nTITLE: ${snapshot.title}\nPUBLISHING: ${JSON.stringify(snapshot.publishing)}\nVARIABLES: ${JSON.stringify(snapshot.variables)}\n\nUse only native Plate operations in the tool catalog. Execute complete tool call to finish turn.`
}

export interface WorkerModelResponse {
  textContent: string
  reasoningText?: string
  toolCalls: AgentToolCall[]
  usage: { totalTokens: number }
}

export function createAssistantProviderMessage(turnId: string, response: WorkerModelResponse): AgentMessage {
  const content: AgentMessagePart[] = []
  if (response.reasoningText) content.push({ type: "reasoning", text: response.reasoningText })
  if (response.textContent) content.push({ type: "text", text: response.textContent })
  for (const call of response.toolCalls) {
    content.push({ type: "tool-call", toolCallId: call.id, toolName: call.name, input: call.args })
  }
  return { id: crypto.randomUUID(), turnId, role: "assistant", content, createdAt: Date.now() }
}

export function createRejectedToolMessage(
  turnId: string,
  calls: readonly AgentToolCall[],
  error: string | undefined,
): AgentMessage {
  return {
    id: crypto.randomUUID(),
    turnId,
    role: "tool",
    content: calls.map((call) => ({
      type: "tool-result",
      toolCallId: call.id,
      toolName: call.name,
      output: { type: "json", value: { ok: false, error } },
    })),
    createdAt: Date.now(),
  }
}

export function createToolResultsMessage(turnId: string, content: AgentMessagePart[]): AgentMessage {
  return { id: crypto.randomUUID(), turnId, role: "tool", content, createdAt: Date.now() }
}

export function createCompletionReminder(turnId: string): AgentMessage {
  return {
    id: crypto.randomUUID(),
    turnId,
    role: "user",
    content: "You must call the complete tool to finish this turn and record your changes.",
    createdAt: Date.now(),
  }
}
