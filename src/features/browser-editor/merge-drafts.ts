import type { UnderleafDocument } from "@/editor/document/schema"

/** What two tabs can both change in the draft. */
export type DraftState = Pick<UnderleafDocument, "title" | "content" | "publishing" | "variables">

type Block = UnderleafDocument["content"][number]

const idOf = (block: Block): string => (block as { id: string }).id
/** Slate keeps a block it did not change as the same object, so most comparisons end at the first test. */
const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b)

export function sameContent(a: readonly Block[], b: readonly Block[]): boolean {
  return a === b || (a.length === b.length && a.every((block, index) => same(block, b[index])))
}

export function sameDraft(a: DraftState, b: DraftState): boolean {
  return a.title === b.title && same(a.publishing, b.publishing) && same(a.variables, b.variables) && sameContent(a.content, b.content)
}

/**
 * Two tabs' versions of one draft as one: `base` is what both started from. Each block, and the title and settings,
 * comes from the tab that changed it; a block changed in both keeps this tab's words, and a block one tab deleted
 * stays when the other one wrote in it.
 */
export function mergeDrafts(base: DraftState, mine: DraftState, theirs: DraftState): DraftState {
  const pick = <K extends "title" | "publishing" | "variables">(key: K): DraftState[K] => same(mine[key], base[key]) ? theirs[key] : mine[key]
  return { title: pick("title"), publishing: pick("publishing"), variables: pick("variables"), content: mergeContent(base.content, mine.content, theirs.content) }
}

function mergeContent(base: Block[], mine: Block[], theirs: Block[]): Block[] {
  if (sameContent(mine, base)) return theirs
  if (sameContent(theirs, base)) return mine
  const before = new Map(base.map((block) => [idOf(block), block]))
  const own = new Map(mine.map((block) => [idOf(block), block]))
  const merged: Block[] = []
  const placed = new Set<string>()
  for (const block of theirs) {
    const id = idOf(block)
    const original = before.get(id)
    const here = own.get(id)
    // Deleted here, and not written in there since.
    if (!here && original && same(block, original)) continue
    merged.push(here && !(original && same(here, original)) ? here : block)
    placed.add(id)
  }
  mine.forEach((block, index) => {
    const id = idOf(block)
    if (placed.has(id)) return
    const original = before.get(id)
    // Deleted there, and not written in here since.
    if (original && same(block, original)) return
    // New here: it goes after the block it follows in this tab.
    let at = 0
    for (let previous = index - 1; previous >= 0; previous -= 1) {
      const found = merged.findIndex((other) => idOf(other) === idOf(mine[previous]!))
      if (found >= 0) { at = found + 1; break }
    }
    merged.splice(at, 0, block)
    placed.add(id)
  })
  return merged.length > 0 ? merged : mine
}
