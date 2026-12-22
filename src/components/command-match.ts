/** The value prefix of a result its own search already matched, such as a place in the document. */
export const FOUND_PREFIX = "found:"

const wordsOf = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)

/**
 * How well a command answers what was typed, from 0 (not at all) to 1. Every word typed must begin a word of the
 * command's name or keywords ("bo" and "bold" find Bold), so letters scattered over a sentence match nothing.
 */
export function matchCommand(value: string, search: string, keywords: string[] = []): number {
  if (value.startsWith(FOUND_PREFIX)) return 0.05
  const typed = wordsOf(search)
  if (typed.length === 0) return search.trim() ? 0 : 1
  const name = wordsOf(value)
  const extra = keywords.flatMap(wordsOf)
  let score = 1
  for (const word of typed) {
    const inName = name.some((other) => other.startsWith(word))
    if (!inName && !extra.some((other) => other.startsWith(word))) return 0
    if (!inName) score = 0.4
  }
  if (score < 1) return score
  if (name.join(" ") === typed.join(" ")) return 1
  return name[0]!.startsWith(typed[0]!) ? 0.9 : 0.7
}
