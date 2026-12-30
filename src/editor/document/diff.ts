import { diffArrays } from "diff"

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

  const tokens: DiffTextToken[] = diffArrays(oldTokens, newTokens).map(({ added, removed, value }) => ({
    type: added ? "added" : removed ? "removed" : "equal",
    text: value.join(""),
  }))
  return { oldText, newText, tokens }
}
