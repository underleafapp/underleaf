/** How a saved version differs from the document as it is now, counted in top-level blocks. */
export interface VersionChanges {
  /** Blocks the version has that the document no longer has. */
  broughtBack: number
  /** Blocks the document has that the version does not. */
  removed: number
  /** Blocks in both whose content differs. */
  edited: number
}

interface BlockLike { id?: unknown }

function blocks(content: readonly unknown[]): Map<string, string> {
  const out = new Map<string, string>()
  content.forEach((node, index) => {
    const id = typeof (node as BlockLike)?.id === "string" ? (node as { id: string }).id : `#${index}`
    out.set(id, JSON.stringify(node, (key, value) => (key === "id" ? undefined : value)))
  })
  return out
}

export function compareVersion(version: readonly unknown[], current: readonly unknown[]): VersionChanges {
  const before = blocks(version)
  const now = blocks(current)
  let broughtBack = 0
  let edited = 0
  for (const [id, json] of before) {
    const match = now.get(id)
    if (match === undefined) broughtBack++
    else if (match !== json) edited++
  }
  let removed = 0
  for (const id of now.keys()) if (!before.has(id)) removed++
  return { broughtBack, removed, edited }
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** One plain sentence about what restoring would change, or null when nothing would. */
export function describeChanges(changes: VersionChanges): string | null {
  const parts: string[] = []
  if (changes.edited) parts.push(`${plural(changes.edited, "block", "blocks")} changed back`)
  if (changes.broughtBack) parts.push(`${plural(changes.broughtBack, "block", "blocks")} brought back`)
  if (changes.removed) parts.push(`${plural(changes.removed, "block", "blocks")} removed`)
  return parts.length ? `Restoring this version: ${parts.join(", ")}.` : null
}
