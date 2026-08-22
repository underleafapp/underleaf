// Attachment marker line appended by the chat input: "--- Image: <url> ---".
const IMAGE_REFERENCE_LINE_RE = /^---\s*image:[^\n]*\n?/gim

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

export function sanitizeMessages(messages: any[]): any[] {
  return messages.map((msg) => {
    if (!msg || typeof msg !== "object") return msg

    if (typeof msg.content === "string") {
      return { ...msg, content: stripImagesFromText(msg.content) }
    }

    if (Array.isArray(msg.content)) {
      if (msg.role === "user") {
        const textParts: string[] = []
        const imageParts: any[] = []
        for (const part of msg.content) {
          if (!part || typeof part !== "object") continue
          if (part.type === "text" && typeof part.text === "string") {
            textParts.push(part.text)
          } else if (part.type === "image" || part.type === "file") {
            textParts.push("[attachment]")
          } else if (part.type === "image_ref" || part.type === "image_data") {
            // Keep structured image parts so multimodal providers can receive
            // the pixels. Persistence strips image_data back to image_ref.
            imageParts.push(part)
          }
        }
        return imageParts.length > 0
          ? { ...msg, content: [{ type: "text", text: textParts.join("\n") || "[empty message]" }, ...imageParts] }
          : { ...msg, content: textParts.join("\n") || "[empty message]" }
      }

      const filteredParts = msg.content.filter((part: any) => {
        if (!part || typeof part !== "object") return false
        return true
      }).map((part: any) => {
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
export function repairToolCallOrdering(messages: any[]): any[] {
  const out: any[] = []
  let pending: {
    assistant: any
    ids: Map<string, number>
    tools: any[]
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
      const kept: any[] = []
      for (const part of msg.content) {
        if (!part || typeof part !== "object" || part.type !== "tool-result") continue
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
        msg.content.some(p => p && typeof p === "object" && p.type === "tool-call")) {
      flush()
      const ids = new Map<string, number>()
      const keptParts: any[] = []
      for (const part of msg.content) {
        if (!part || typeof part !== "object" || part.type !== "tool-call") {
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

export function compactPastSetBlocks(messages: any[], sessionBlocks?: any[]): any[] {
  if (!Array.isArray(messages) || messages.length <= 6) return messages

  let recentStartIndex = Math.max(1, messages.length - 4)

  while (recentStartIndex > 1) {
    const msg = messages[recentStartIndex]
    const isToolMsg = msg?.role === "tool" || (Array.isArray(msg?.content) && msg.content.some((p: any) => p?.type === "tool-result"))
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
    if (msg.role === "user" && typeof msg.content === "string" && !msg.content.startsWith("SYSTEM")) {
      const text = msg.content.trim()
      if (text) {
        userPrompts.push(text.length > 200 ? text.slice(0, 200) + "..." : text)
      }
    }

    // Extract tool call outcomes from assistant messages
    if (msg.role === "assistant" && Array.isArray(msg.content)) {
      for (const part of msg.content) {
        if (part && typeof part === "object" && part.type === "tool-call") {
          const tn = part.toolName || ""
          const args = part.input || part.args || {}
          let summary = ""
          if (tn === "addBlock" || tn === "insertBlock") summary = `Added ${args.type} block`
          else if (tn === "updateBlock") summary = `Updated block ${args.blockId}`
          else if (tn === "removeBlock") summary = `Removed block ${args.blockId}`
          else if (tn === "reorderBlocks") summary = "Reordered blocks"
          else if (tn === "setBlocks") summary = "Replaced all blocks"
          else if (tn === "setTitle") summary = `Set title to "${args.title}"`
          else if (tn === "askUser") summary = `Asked user: ${String(args.question || "").slice(0, 80)}`
          else if (tn === "complete") summary = "Completed document"
          if (summary) toolOutcomes.push(summary)
        }
      }
    }

    // Extract tool results (success/failure)
    if (msg.role === "tool" && Array.isArray(msg.content)) {
      for (const part of msg.content) {
        if (part && typeof part === "object" && part.type === "tool-result") {
          const tn = part.toolName || ""
          const output = part.output?.value || {}
          const status = (output as any)?.status || "completed"
          if (status === "answered") toolOutcomes.push(`User answered question`)
        }
      }
    }
  }

  const blockContentHints: string[] = []
  if (sessionBlocks) {
    for (const b of sessionBlocks) {
      if (!b || typeof b !== "object") continue
      const d = (b as any).data
      if (!d) continue
      if (b.type === "code" && typeof d.code === "string" && d.code.trim()) {
        const snippet = d.code.length > 1500 ? d.code.slice(0, 1500) + "... [truncated]" : d.code
        blockContentHints.push(`code block ${b.id}${b.name ? ` ("${b.name}")` : ""}:\n${snippet}`)
      } else if (b.type === "math" && typeof d.equation === "string" && d.equation.trim()) {
        blockContentHints.push(`math block ${b.id}: equation = ${d.equation}`)
      }
    }
  }

  const blockHintSection = blockContentHints.length > 0
    ? "\nCURRENT CODE/MATH BLOCK CONTENT:\n" + blockContentHints.join("\n---\n")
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
    ". Current block IDs and types are listed in the system prompt." +
    blockHintSection

  return [firstMsg, { role: "user", content: summaryText }, ...recentMessages]
}

export function extractCleanTitle(userMessage?: string): string {
  if (!userMessage?.trim()) return "Untitled Chat"

  let text = userMessage.trim()
  text = text.replace(/--- From:[^-\n]+---/gi, "").trim()
  text = text.replace(IMAGE_REFERENCE_LINE_RE, "").trim()
  text = text.replace(/```[\s\S]*?```/g, "").trim()
  text = text.replace(/^(do all of these|please|create a|write a|make a|generate a|build a|help with|can you|i want to|add a|add)\s+/i, "").trim()

  const titleMatch = text.match(/^(?:title|assignment|subject|lab|report):\s*([^\n]+)/i)
  if (titleMatch && titleMatch[1]?.trim()) {
    const raw = titleMatch[1].trim()
    if (raw.length <= 50) return raw.charAt(0).toUpperCase() + raw.slice(1)
  }

  const lines = text.split("\n").map(l => l.trim()).filter(Boolean)
  const firstLine = lines[0] || ""

  if (firstLine && firstLine.length <= 60 && !/[{}[\]]/.test(firstLine)) {
    const cleaned = firstLine.replace(/^(document|assignment|report|lab report):\s*/i, "").trim()
    if (cleaned) return cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
  }

  if (firstLine) {
    let promptText = firstLine.replace(/\b(that|which|to|for|with|and|by|using)\b.*$/i, "").trim()
    if (!promptText) promptText = firstLine
    const words = promptText.split(/\s+/).slice(0, 5)
    let summary = words.join(" ")
    summary = summary.replace(/\b(a|an|the|and|or|to|for|in|of|with|on|by|that|is|are)\b$/i, "").trim()
    if (summary.length < firstLine.length) summary += "…"
    return summary.charAt(0).toUpperCase() + summary.slice(1)
  }

  return "Untitled Chat"
}

export function generateAccomplishmentSummary(session: { messages?: any[]; title?: string }): string {
  const actions: string[] = []
  const seenActions = new Set<string>()

  function addAction(action: string) {
    if (!seenActions.has(action)) {
      seenActions.add(action)
      actions.push(action)
    }
  }

  for (const msg of session.messages || []) {
    if (!msg) continue
    const parts = Array.isArray(msg.content) ? msg.content : [msg]
    for (const part of parts) {
      if (!part) continue
      const isTool = part.type === "tool-call" || part.type === "tool_call" || Boolean(part.toolName)
      if (isTool) {
        const toolName = part.toolName || part.name
        const args = (part.args || part.parameters || part.input || {}) as Record<string, any>

        if (toolName === "addBlock" || toolName === "insertBlock") {
          const blockType = args.type || args.block?.type
          if (blockType === "barchart") addAction("Added bar chart")
          else if (blockType === "cover") addAction("Created cover page")
          else if (blockType === "toc") addAction("Formatted TOC")
          else if (blockType === "table") addAction("Inserted table")
          else if (blockType === "math") addAction("Added math equation")
          else if (blockType === "code") addAction("Added code block")
          else if (blockType === "callout") addAction("Added callout")
          else if (blockType === "blockquote") addAction("Added quote")
          else if (blockType === "definition") addAction("Added definition")
          else if (blockType === "appendix") addAction("Added appendix")
          else if (blockType === "section") addAction("Added section")
          else if (blockType) addAction(`Added ${blockType}`)
        } else if (toolName === "updateBlock" || toolName === "patchBlockContent") {
          const blockType = args.type || args.block?.type
          if (blockType === "toc") addAction("Fixed TOC formatting")
          else if (blockType === "barchart") addAction("Updated bar chart")
          else if (blockType === "table") addAction("Formatted table")
          else if (blockType === "section") addAction("Updated section content")
          else addAction("Updated document content")
        } else if (toolName === "reorderBlocks") {
          addAction("Reordered sections")
        } else if (toolName === "removeBlock") {
          addAction("Removed block")
        } else if (toolName === "setTitle") {
          addAction("Set document title")
        } else if (toolName === "setPdfOption") {
          addAction("Configured page layout")
        } else if (toolName === "setCover") {
          addAction(args.enabled === false ? "Removed cover page" : "Updated cover page")
        } else if (toolName === "selectTemplate") {
          addAction("Applied template")
        }
      }
    }
  }

  if (actions.length > 0) {
    if (actions.length === 1) return actions[0]
    if (actions.length === 2) return `${actions[0]} & ${actions[1].toLowerCase()}`
    return `${actions[0]}, ${actions[1].toLowerCase()} & ${actions.length - 2} more`
  }

  const lastUserMsg = [...(session.messages || [])].reverse().find(m => m.role === "user" && typeof m.content === "string" && !m.content.startsWith("SYSTEM"))
  if (lastUserMsg && typeof lastUserMsg.content === "string") {
    return extractCleanTitle(lastUserMsg.content)
  }

  return session.title || "Untitled Chat"
}

function lastMessageWasAskUser(messages?: any[]): boolean {
  if (!messages || messages.length === 0) return false
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i]
    if (msg?.role === "assistant") {
      if (Array.isArray(msg.content)) {
        return msg.content.some(
          (part: any) =>
            (part.type === "tool-call") &&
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
  blockCount?: number,
  pastMessages?: any[]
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

function hasPriorDocEdits(messages?: any[]): boolean {
  if (!Array.isArray(messages)) return false
  const editingTools = new Set([
    "addBlock", "insertBlock", "updateBlock", "patchBlockContent",
    "removeBlock", "setBlocks", "reorderBlocks", "setTitle", "setPdfOption", "setCover", "selectTemplate",
  ])
  for (const msg of messages) {
    if (!msg || msg.role !== "assistant" || !Array.isArray(msg.content)) continue
    for (const part of msg.content) {
      if (part && typeof part === "object" && part.type === "tool-call" && editingTools.has(part.toolName)) {
        return true
      }
    }
  }
  return false
}
