export type DocumentNodeRecord = Record<string, unknown>

export function isNodeRecord(value: unknown): value is DocumentNodeRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

export function nodeChildren(value: unknown): readonly unknown[] {
  return isNodeRecord(value) && Array.isArray(value.children) ? value.children : []
}

export function nodeType(value: unknown, fallback = ""): string {
  return isNodeRecord(value) && typeof value.type === "string" ? value.type : fallback
}

export function nodeId(value: unknown): string | undefined {
  if (!isNodeRecord(value) || typeof value.id !== "string") return undefined
  const id = value.id.trim()
  return id || undefined
}

export function firstNodeString(value: unknown, keys: readonly string[]): string | undefined {
  if (!isNodeRecord(value)) return undefined
  for (const key of keys) {
    const candidate = value[key]
    if (typeof candidate === "string") return candidate
  }
  return undefined
}

/** Extract visible text without recursing through an untrusted editor tree. */
export function documentNodeText(value: unknown): string {
  const chunks: string[] = []
  const pending: unknown[] = Array.isArray(value) ? [...value].reverse() : [value]
  while (pending.length > 0) {
    const current = pending.pop()
    if (typeof current === "string") {
      chunks.push(current)
      continue
    }
    if (!isNodeRecord(current)) continue
    if (typeof current.text === "string") {
      chunks.push(current.text)
      continue
    }
    const children = nodeChildren(current)
    for (let index = children.length - 1; index >= 0; index -= 1) pending.push(children[index])
  }
  return chunks.join("")
}

/** Collect identities from every nested element while ignoring malformed leaves. */
export function collectNodeIds(value: unknown): Set<string> {
  const ids = new Set<string>()
  const pending: unknown[] = Array.isArray(value) ? [...value].reverse() : [value]
  while (pending.length > 0) {
    const current = pending.pop()
    if (!isNodeRecord(current)) continue
    const id = nodeId(current)
    if (id) ids.add(id)
    const children = nodeChildren(current)
    for (let index = children.length - 1; index >= 0; index -= 1) pending.push(children[index])
  }
  return ids
}

/** Allocate a collision-free identity without mutating the caller's set. */
export function uniqueNodeId(
  usedIds: ReadonlySet<string>,
  factory: () => string = () => crypto.randomUUID(),
): string {
  const candidate = String(factory()).trim()
  const base = candidate || "node"
  if (!usedIds.has(base)) return base
  let suffix = 1
  while (usedIds.has(`${base}-${suffix}`)) suffix += 1
  return `${base}-${suffix}`
}
