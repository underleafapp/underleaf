import { stripImagesFromText } from "../messages"
import { isSupportedAttachmentContentType } from "../media"
import type { AgentMessage, AgentMessagePart, ToolDefinition } from "../model-types"
import type { Provider } from "../types"
import { AgentModelError } from "../model-errors"

type JsonObject = Record<string, unknown>

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function partsFor(message: AgentMessage): readonly AgentMessagePart[] {
  return Array.isArray(message.content) ? message.content : []
}

function stringField(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined
}

function partInput(part: AgentMessagePart): unknown {
  return part.input ?? part.args ?? {}
}

function partOutput(part: AgentMessagePart): unknown {
  if (isObject(part.output) && "value" in part.output) return part.output.value
  return part.output ?? part.result ?? "{}"
}

export interface OpenAIMessage {
  role: "system" | "user" | "assistant" | "tool"
  content?: string | null | OpenAIContentPart[]
  tool_calls?: OpenAIToolCall[]
  tool_call_id?: string
  reasoning_content?: string
}

export type OpenAIContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } }
  | { type: "file"; file: { filename: string; file_data: string } }

export interface OpenAIToolCall {
  id: string
  type: "function"
  function: { name: string; arguments: string }
}

/** Map canonical messages to the OpenAI Chat Completions boundary. */
export function convertToOpenAIMessages(systemPrompt: string, messages: readonly AgentMessage[], preserveReasoning = false): OpenAIMessage[] {
  const result: OpenAIMessage[] = [{ role: "system", content: systemPrompt }]
  for (const message of messages) {
    if (!message || typeof message !== "object") continue
    if (message.role === "user") {
      if (typeof message.content === "string") {
        result.push({ role: "user", content: message.content })
      } else {
        const content: OpenAIContentPart[] = []
        for (const part of partsFor(message)) {
          if (part.type === "text" && typeof part.text === "string") {
            content.push({ type: "text", text: stripImagesFromText(part.text) })
          } else if ((part.type === "image_data" || part.type === "image_url") && (typeof part.data === "string" || typeof part.url === "string")) {
            const rawUrl = part.data ?? part.url
            if (rawUrl) content.push({ type: "image_url", image_url: { url: rawUrl } })
          } else if (part.type === "image_ref" && typeof part.url === "string") {
            content.push({ type: "image_url", image_url: { url: part.url } })
          } else if ((part.type === "file_data" || part.type === "file_url") && (typeof part.data === "string" || typeof part.url === "string")) {
            const fileData = part.data ?? part.url
            if (fileData) content.push({ type: "file", file: { filename: part.filename || "attachment.pdf", file_data: fileData } })
          }
        }
        result.push({ role: "user", content: content.length > 0 ? content : [{ type: "text", text: "" }] })
      }
    } else if (message.role === "assistant") {
      if (typeof message.content === "string") {
        result.push({ role: "assistant", content: message.content })
      } else {
        const textParts: string[] = []
        const reasoningParts: string[] = []
        const toolCalls: OpenAIToolCall[] = []
        for (const part of partsFor(message)) {
          if (part.type === "text" && typeof part.text === "string") textParts.push(part.text)
          if (part.type === "reasoning" && typeof part.text === "string") reasoningParts.push(part.text)
          if (part.type === "tool-call") {
            toolCalls.push({
              id: part.toolCallId || part.id || `call_${crypto.randomUUID().slice(0, 8)}`,
              type: "function",
              function: {
                name: part.toolName || part.name || "unknown",
                arguments: JSON.stringify(partInput(part)),
              },
            })
          }
        }
        const entry: OpenAIMessage = { role: "assistant" }
        if (textParts.length > 0) entry.content = textParts.join("")
        if (toolCalls.length > 0) {
          entry.content = entry.content || null
          entry.tool_calls = toolCalls
        }
        if (preserveReasoning && reasoningParts.length > 0) entry.reasoning_content = reasoningParts.join("")
        if (entry.content === undefined && toolCalls.length === 0) entry.content = ""
        result.push(entry)
      }
    } else if (message.role === "tool") {
      for (const part of partsFor(message)) {
        if (part.type !== "tool-result") continue
        const output = partOutput(part)
        result.push({
          role: "tool",
          tool_call_id: part.toolCallId || part.id || "",
          content: typeof output === "string" ? output : JSON.stringify(output),
        })
      }
    }
  }
  return result
}

export type ResponsesInputItem =
  | { role: "user" | "assistant"; content: string | ResponsesContentPart[] }
  | { type: "function_call"; call_id: string; name: string; arguments: string }
  | { type: "function_call_output"; call_id: string; output: string }

type ResponsesContentPart =
  | { type: "input_text"; text: string }
  | { type: "input_image"; image_url: string; detail: "auto" }
  | { type: "input_file"; filename: string; file_data: string }

/** Map canonical messages to OpenAI Responses input items. */
export function convertToResponsesInput(messages: readonly AgentMessage[]): ResponsesInputItem[] {
  const result: ResponsesInputItem[] = []
  for (const message of messages) {
    if (!message || typeof message !== "object") continue
    if (message.role === "user") {
      if (typeof message.content === "string") result.push({ role: "user", content: message.content })
      else {
        const content: ResponsesContentPart[] = []
        for (const part of partsFor(message)) {
          if (part.type === "text" && typeof part.text === "string") content.push({ type: "input_text", text: stripImagesFromText(part.text) })
          else if ((part.type === "image_data" || part.type === "image_url") && (typeof part.data === "string" || typeof part.url === "string")) {
            const imageUrl = part.data ?? part.url
            if (imageUrl) content.push({ type: "input_image", image_url: imageUrl, detail: "auto" })
          } else if (part.type === "image_ref" && typeof part.url === "string") content.push({ type: "input_image", image_url: part.url, detail: "auto" })
          else if ((part.type === "file_data" || part.type === "file_url") && (typeof part.data === "string" || typeof part.url === "string")) {
            const fileData = part.data ?? part.url
            if (fileData) content.push({ type: "input_file", filename: part.filename || "attachment.pdf", file_data: fileData })
          }
        }
        result.push({ role: "user", content: content.length > 0 ? content : "" })
      }
    } else if (message.role === "assistant") {
      if (typeof message.content === "string") result.push({ role: "assistant", content: message.content })
      else {
        const textParts: string[] = []
        const toolCalls: Array<Extract<ResponsesInputItem, { type: "function_call" }>> = []
        for (const part of partsFor(message)) {
          if (part.type === "text" && typeof part.text === "string") textParts.push(part.text)
          if (part.type === "tool-call") toolCalls.push({ type: "function_call", call_id: part.toolCallId || part.id || `call_${crypto.randomUUID().slice(0, 8)}`, name: part.toolName || part.name || "unknown", arguments: JSON.stringify(partInput(part)) })
        }
        if (textParts.length > 0) result.push({ role: "assistant", content: textParts.join("") })
        else if (toolCalls.length === 0) result.push({ role: "assistant", content: "" })
        result.push(...toolCalls)
      }
    } else {
      for (const part of partsFor(message)) {
        if (part.type !== "tool-result") continue
        const output = partOutput(part)
        result.push({ type: "function_call_output", call_id: part.toolCallId || part.id || "", output: typeof output === "string" ? output : JSON.stringify(output) })
      }
    }
  }
  return result
}

interface GeminiContent { role: "user" | "model"; parts: Array<Record<string, unknown>> }

/** Map canonical messages to the Gemini content boundary. */
export function convertToGeminiMessages(systemPrompt: string, messages: readonly AgentMessage[]): {
  contents: GeminiContent[]
  systemInstruction?: { role: "system"; parts: [{ text: string }] }
} {
  const contents: GeminiContent[] = []
  for (const message of messages) {
    if (!message || typeof message !== "object") continue
    if (message.role === "user") {
      if (typeof message.content === "string") contents.push({ role: "user", parts: [{ text: message.content }] })
      else {
        const parts: Array<Record<string, unknown>> = []
        for (const part of partsFor(message)) {
          if (part.type === "text" && typeof part.text === "string") parts.push({ text: stripImagesFromText(part.text) })
          else if ((part.type === "image_data" || part.type === "image_url" || part.type === "file_data") && (typeof part.data === "string" || typeof part.url === "string")) {
            const raw = part.data ?? part.url
            if (!raw) continue
            const match = raw.match(/^data:([^;]+);base64,(.+)$/s)
            if (match) parts.push({ inlineData: { mimeType: part.contentType || match[1], data: match[2] } })
            else if (raw.startsWith("http://") || raw.startsWith("https://")) parts.push({ text: `[Attached image: ${part.filename || "image"}]` })
          } else if (part.type === "image_ref" && typeof part.url === "string") parts.push({ text: `[Attached image: ${part.filename || "image"}]` })
        }
        contents.push({ role: "user", parts: parts.length > 0 ? parts : [{ text: "" }] })
      }
    } else if (message.role === "assistant") {
      if (typeof message.content === "string") contents.push({ role: "model", parts: [{ text: message.content }] })
      else {
        const parts: Array<Record<string, unknown>> = []
        for (const part of partsFor(message)) {
          if (part.type === "text" && part.text) parts.push({ text: part.text })
          if (part.type === "tool-call") parts.push({ functionCall: { name: part.toolName || part.name || "unknown", args: partInput(part) } })
        }
        if (parts.length > 0) contents.push({ role: "model", parts })
      }
    } else {
      const functionParts: Array<Record<string, unknown>> = []
      for (const part of partsFor(message)) {
        if (part.type !== "tool-result") continue
        const output = partOutput(part)
        functionParts.push({ functionResponse: { name: part.toolName || "unknown", response: isObject(output) ? output : { result: output } } })
      }
      if (functionParts.length > 0) contents.push({ role: "user", parts: functionParts })
    }
  }
  return { contents, systemInstruction: { role: "system", parts: [{ text: systemPrompt }] } }
}

export function convertToOpenAITools(toolDefs: readonly ToolDefinition[]): OpenAITool[] {
  return toolDefs.map((tool) => ({ type: "function", function: { name: tool.name, description: tool.description, parameters: tool.parameters } }))
}

export interface OpenAITool {
  type: "function"
  function: { name: string; description?: string; parameters: Record<string, unknown> }
}

export interface ResponsesTool {
  type: "function"
  name: string
  description?: string
  parameters: Record<string, unknown>
}

export function convertToResponsesTools(toolDefs: readonly ToolDefinition[]): ResponsesTool[] {
  return toolDefs.map((tool) => ({ type: "function", name: tool.name, description: tool.description, parameters: tool.parameters }))
}

export function convertToGeminiTools(toolDefs: readonly ToolDefinition[]): Array<{ functionDeclarations: Array<{ name: string; description?: string; parameters: Record<string, unknown> }> }> {
  return [{ functionDeclarations: toolDefs.map((tool) => ({ name: tool.name, description: tool.description, parameters: tool.parameters })) }]
}

/** Validate hydrated media before it crosses into a provider adapter. */
export function validateProviderMedia(provider: Provider, messages: readonly AgentMessage[]): void {
  for (const message of messages) {
    for (const part of partsFor(message)) {
      if (part.type === "image_ref" || part.type === "file_ref") throw new AgentModelError("MODEL_ATTACHMENT_UNAVAILABLE", "An attachment could not be loaded for this agent turn.", { retryable: true })
      if (part.type !== "image_data" && part.type !== "file_data") continue
      const data = typeof part.data === "string" ? part.data : ""
      const contentType = typeof part.contentType === "string" ? part.contentType.split(";", 1)[0].toLowerCase() : ""
      if (!data.startsWith("data:") || !/^data:[^;]+;base64,[A-Za-z0-9+/=\s]+$/s.test(data)) throw new AgentModelError("MODEL_ATTACHMENT_UNAVAILABLE", "An attachment could not be loaded for this agent turn.", { retryable: true })
      if (!contentType) throw new AgentModelError("MODEL_ATTACHMENT_UNAVAILABLE", "Attachment media type is missing.", { retryable: false })
      if (!isSupportedAttachmentContentType(contentType)) throw new AgentModelError("MODEL_MEDIA_UNSUPPORTED", "This attachment media type is not supported.", { retryable: false })
      if (part.type === "image_data" && provider === "deepseek") throw new AgentModelError("MODEL_MEDIA_UNSUPPORTED", "This model does not support image attachments.", { retryable: false })
      if (part.type === "image_data" && !contentType.startsWith("image/")) throw new AgentModelError("MODEL_MEDIA_UNSUPPORTED", "Image data has an unsupported media type.", { retryable: false })
      if (part.type === "file_data" && contentType !== "application/pdf") throw new AgentModelError("MODEL_MEDIA_UNSUPPORTED", "Only PDF attachments are supported by the agent.", { retryable: false })
      if (part.type === "file_data" && provider === "gemini" && !supportsPdf(provider)) throw new AgentModelError("MODEL_MEDIA_UNSUPPORTED", "This model does not support PDF attachments.", { retryable: false })
      if (!data.toLowerCase().startsWith(`data:${contentType};`)) throw new AgentModelError("MODEL_ATTACHMENT_UNAVAILABLE", "Attachment metadata does not match its data.", { retryable: false })
    }
  }
}

function supportsPdf(provider: Provider): boolean {
  return provider === "openai" || provider === "gemini"
}
