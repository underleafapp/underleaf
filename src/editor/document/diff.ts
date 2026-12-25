export interface DiffTextToken {
  type: "equal" | "added" | "removed"
  text: string
}

export interface InlineTextDiff {
  oldText: string
  newText: string
  tokens: DiffTextToken[]
}

function tokenizeText(text: string): string[] {
  return text.match(/\s+|[^\s]+/g) ?? []
}

/**
 * Produces a small, deterministic word-level diff. Whitespace is retained as
 * a token so the renderer can display the exact text from both versions.
 * Very large text pairs use a bounded replacement diff to avoid quadratic
 * memory growth in the sidebar.
 */
export function diffInlineText(oldText: string, newText: string): InlineTextDiff {
  if (oldText === newText) return { oldText, newText, tokens: oldText ? [{ type: "equal", text: oldText }] : [] }

  const oldTokens = tokenizeText(oldText)
  const newTokens = tokenizeText(newText)
  const maxCells = 250_000
  if (oldTokens.length * newTokens.length > maxCells) {
    return {
      oldText,
      newText,
      tokens: [
        ...(oldText ? [{ type: "removed" as const, text: oldText }] : []),
        ...(newText ? [{ type: "added" as const, text: newText }] : []),
      ],
    }
  }

  const rows = oldTokens.length + 1
  const columns = newTokens.length + 1
  const lcs = Array.from({ length: rows }, () => new Uint32Array(columns))
  for (let oldIndex = oldTokens.length - 1; oldIndex >= 0; oldIndex -= 1) {
    for (let newIndex = newTokens.length - 1; newIndex >= 0; newIndex -= 1) {
      lcs[oldIndex][newIndex] = oldTokens[oldIndex] === newTokens[newIndex]
        ? lcs[oldIndex + 1][newIndex + 1] + 1
        : Math.max(lcs[oldIndex + 1][newIndex], lcs[oldIndex][newIndex + 1])
    }
  }

  const tokens: DiffTextToken[] = []
  const push = (type: DiffTextToken["type"], text: string) => {
    if (!text) return
    const previous = tokens[tokens.length - 1]
    if (previous?.type === type) previous.text += text
    else tokens.push({ type, text })
  }

  let oldIndex = 0
  let newIndex = 0
  while (oldIndex < oldTokens.length || newIndex < newTokens.length) {
    if (oldIndex < oldTokens.length && newIndex < newTokens.length && oldTokens[oldIndex] === newTokens[newIndex]) {
      push("equal", oldTokens[oldIndex])
      oldIndex += 1
      newIndex += 1
    } else if (newIndex < newTokens.length && (oldIndex >= oldTokens.length || lcs[oldIndex][newIndex + 1] >= lcs[oldIndex + 1][newIndex])) {
      push("added", newTokens[newIndex])
      newIndex += 1
    } else {
      push("removed", oldTokens[oldIndex])
      oldIndex += 1
    }
  }

  return { oldText, newText, tokens }
}
