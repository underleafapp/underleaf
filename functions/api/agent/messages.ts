export function stripImagesFromText(text: string): string {
  if (!text.includes("data:image/")) return text
  return text.replace(/data:image\/[a-zA-Z0-9+\/]+;base64,[a-zA-Z0-9+\/=]+/g, "[image base64 hidden]")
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
        for (const part of msg.content) {
          if (!part || typeof part !== "object") continue
          if (part.type === "text" && typeof part.text === "string") {
            textParts.push(part.text)
          } else if (part.type === "image" || part.type === "file") {
            textParts.push("[attachment]")
          }
        }
        return { ...msg, content: textParts.join("\n") || "[empty message]" }
      }

      const filteredParts = msg.content.filter((part: any) => {
        if (!part || typeof part !== "object") return false
        if (part.type === "reasoning") return false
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
        return part
      })

      return { ...msg, content: filteredParts }
    }

    return msg
  })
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

  const userPrompts: string[] = []
  for (const msg of middleMessages) {
    if (msg.role === "user" && typeof msg.content === "string" && !msg.content.startsWith("SYSTEM")) {
      const text = msg.content.trim()
      if (text) {
        userPrompts.push(text.length > 100 ? text.slice(0, 100) + "..." : text)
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

  const summaryText = userPrompts.length > 0
    ? "SYSTEM CONTEXT COMPACTION: " + middleMessages.length + " past messages compacted. Previous requests: [" + userPrompts.join("; ") + "]. Current block IDs and types are listed in the system prompt." + blockHintSection
    : "SYSTEM CONTEXT COMPACTION: " + middleMessages.length + " past messages compacted." + blockHintSection

  return [firstMsg, { role: "user", content: summaryText }, ...recentMessages]
}

export function extractCleanTitle(userMessage?: string): string {
  if (!userMessage?.trim()) return "Untitled Chat"

  let text = userMessage.trim()
  text = text.replace(/--- From:[^-\n]+---/gi, "").trim()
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
