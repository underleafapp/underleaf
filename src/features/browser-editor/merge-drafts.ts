import type { UnderleafDocument } from "@underleaf/document-core/schema"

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

/** Whether blocks of the base stand in another order here (blocks added or deleted do not count). */
function reordered(base: Block[], now: Block[]): boolean {
  const place = new Map(base.map((block, index) => [idOf(block), index]))
  let last = -1
  return now.some((block) => {
    const at = place.get(idOf(block))
    if (at === undefined) return false
    const back = at < last
    last = at
    return back
  })
}

function mergeContent(base: Block[], mine: Block[], theirs: Block[]): Block[] {
  if (sameContent(mine, base)) return theirs
  if (sameContent(theirs, base)) return mine
  const byId = (blocks: Block[]) => new Map(blocks.map((block) => [idOf(block), block]))
  const before = byId(base)
  const own = byId(mine)
  const other = byId(theirs)
  const untouched = (block: Block) => { const original = before.get(idOf(block)); return original !== undefined && same(block, original) }
  // The order is the tab's that moved blocks; this one's when both did.
  const [frame, rest] = reordered(base, mine) ? [mine, theirs] : [theirs, mine]
  const inFrame = byId(frame)
  const inRest = byId(rest)
  const merged: Block[] = []
  for (const block of frame) {
    const id = idOf(block)
    // Deleted in one tab, and not written in since in the other.
    if (!inRest.has(id) && untouched(block)) continue
    const here = own.get(id)
    const there = other.get(id)
    merged.push(here && there ? (untouched(here) ? there : here) : block)
  }
  rest.forEach((block, index) => {
    if (inFrame.has(idOf(block)) || untouched(block)) return
    // Only in this tab: it goes after the block it follows there.
    let at = 0
    for (let previous = index - 1; previous >= 0; previous -= 1) {
      const found = merged.findIndex((placed) => idOf(placed) === idOf(rest[previous]!))
      if (found >= 0) { at = found + 1; break }
    }
    merged.splice(at, 0, block)
  })
  return merged.length > 0 ? merged : mine
}
