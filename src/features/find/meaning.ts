import { NodeApi, type TElement } from "platejs"
import { isTextBlock } from "./find-matches"

/** One passage the model reads: its number in the list, the block to jump to and its text. */
export interface Passage {
  n: number
  /** Id of the block (or the nearest block above it that has one), as the page marks it with `data-block-id`. */
  blockId: string
  text: string
}

const PASSAGE_CHARS = 240
const MAX_PASSAGES = 300
const MAX_TOTAL_CHARS = 40_000
const MAX_RESULTS = 12

/**
 * The document's text blocks as numbered passages, in reading order, trimmed to what one question can hold. `cut` says
 * the document goes on past the last passage, so a search covers only its start.
 */
export function collectPassages(children: readonly unknown[]): Passage[] & { cut?: boolean } {
  const passages: Passage[] & { cut?: boolean } = []
  let total = 0
  const walk = (nodes: readonly unknown[], inherited: string | undefined) => {
    for (const node of nodes) {
      if (passages.length >= MAX_PASSAGES || total >= MAX_TOTAL_CHARS) {
        if (isTextBlock(node) || Array.isArray((node as TElement)?.children)) passages.cut = true
        return
      }
      const element = node as TElement & { id?: unknown }
      const own = typeof element?.id === "string" ? element.id : inherited
      if (isTextBlock(node)) {
        const text = NodeApi.string(node).replace(/\s+/g, " ").trim()
        if (!text || !own) continue
        const clipped = text.length > PASSAGE_CHARS ? `${text.slice(0, PASSAGE_CHARS)}…` : text
        total += clipped.length
        passages.push({ n: passages.length + 1, blockId: own, text: clipped })
      } else if (Array.isArray(element?.children)) walk(element.children, own)
    }
  }
  walk(children, undefined)
  return passages
}

export function passageList(passages: readonly Passage[]): string {
  return passages.map((passage) => `[${passage.n}] ${passage.text}`).join("\n")
}

export function meaningInstruction(query: string): string {
  return [
    "Below is a document as numbered passages.",
    `Find every passage that is about: ${query.trim()}`,
    "Match on meaning, not on exact words: a passage counts when it covers the topic in other words too.",
    `Answer with ONLY a JSON array of passage numbers, most relevant first, at most ${MAX_RESULTS} (for example [4, 9]). Answer [] when nothing fits.`,
  ].join("\n")
}

/**
 * The passages named in the model's answer, in its order, once each. The answer's list is its first bracketed JSON
 * array of numbers (an earlier "[see note]" is prose); entries that are not whole passage numbers (-1, 3.7, 1e400)
 * are ignored.
 */
export function parseMeaningAnswer(answer: string, passages: readonly Passage[]): Passage[] {
  let numbers: number[] = []
  for (const candidate of answer.match(/\[[^\[\]]*\]/g) ?? []) {
    let parsed: unknown
    try {
      parsed = JSON.parse(candidate)
    } catch {
      continue
    }
    if (!Array.isArray(parsed) || !parsed.every((entry) => typeof entry === "number")) continue
    numbers = (parsed as number[]).filter((n) => Number.isSafeInteger(n) && n > 0)
    break
  }
  const seen = new Set<number>()
  const found: Passage[] = []
  for (const n of numbers) {
    const passage = passages[n - 1]
    if (!passage || seen.has(n)) continue
    seen.add(n)
    found.push(passage)
    if (found.length >= MAX_RESULTS) break
  }
  return found
}
