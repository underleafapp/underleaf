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

type Settings = Record<string, unknown>
const settingsObject = (value: unknown): Settings | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Settings : undefined

function mergeSettingsFields(base: Settings, mine: Settings, theirs: Settings): Settings {
  const keys = new Set([...Object.keys(mine), ...Object.keys(theirs)])
  return Object.fromEntries([...keys].map((key) => [key, same(mine[key], base[key]) ? theirs[key] : mine[key]])
    .filter(([, value]) => value !== undefined))
}

function mergePublishing(base: DraftState["publishing"], mine: DraftState["publishing"], theirs: DraftState["publishing"]): DraftState["publishing"] {
  if (same(mine, base)) return theirs
  if (same(theirs, base)) return mine
  const previous: Settings = base ?? {}
  const local: Settings = mine ?? {}
  const remote: Settings = theirs ?? {}
  const out = mergeSettingsFields(previous, local, remote)
  for (const key of ["frontMatter", "coverPage"]) {
    const m = settingsObject(local[key])
    const t = settingsObject(remote[key])
    if (m && t) out[key] = mergeSettingsFields(settingsObject(previous[key]) ?? {}, m, t)
  }
  // Overrides from a different theme cannot be carried onto the theme that won.
  if (local.theme === remote.theme) {
    const style = mergeSettingsFields(settingsObject(previous.style) ?? {}, settingsObject(local.style) ?? {}, settingsObject(remote.style) ?? {})
    if (Object.keys(style).length > 0) out.style = style
    else delete out.style
  } else {
    const themed = local.theme === previous.theme ? remote : local
    for (const key of ["style", "styleRef"]) {
      if (themed[key] === undefined) delete out[key]
      else out[key] = themed[key]
    }
  }
  return out as DraftState["publishing"]
}

function mergeVariables(base: DraftState["variables"], mine: DraftState["variables"], theirs: DraftState["variables"]): DraftState["variables"] {
  if (same(mine, base)) return theirs
  if (same(theirs, base)) return mine
  const byKey = (list: DraftState["variables"]) => new Map((list ?? []).map((v) => [v.key, v]))
  const bMap = byKey(base)
  const mMap = byKey(mine)
  const tMap = byKey(theirs)
  if (bMap.size !== base.length || mMap.size !== mine.length || tMap.size !== theirs.length) return mine
  const keys = new Set([...mMap.keys(), ...tMap.keys()])
  const out: DraftState["variables"] = []
  for (const key of keys) {
    const b = bMap.get(key)
    const m = mMap.get(key)
    const t = tMap.get(key)
    const chosen = same(m, b) ? t : m
    if (chosen) out.push(chosen)
  }
  return out
}

/** Keep independent edits from both tabs, preferring this tab when the same field or block changed twice. */
export function mergeDrafts(base: DraftState, mine: DraftState, theirs: DraftState): DraftState {
  const title = same(mine.title, base.title) ? theirs.title : mine.title
  return {
    title,
    publishing: mergePublishing(base.publishing, mine.publishing, theirs.publishing),
    variables: mergeVariables(base.variables, mine.variables, theirs.variables),
    content: mergeContent(base.content, mine.content, theirs.content),
  }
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
