/** Minimal structural helpers shared by runtime-neutral codecs. */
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

/** Allocate a collision-free identity without mutating the caller's set. */
export function uniqueNodeId(
  usedIds: ReadonlySet<string>,
  factory: () => string = () => crypto.randomUUID(),
): string {
  const candidate = String(factory()).trim() || "node"
  if (!usedIds.has(candidate)) return candidate
  let suffix = 1
  while (usedIds.has(`${candidate}-${suffix}`)) suffix += 1
  return `${candidate}-${suffix}`
}

export function firstNodeString(value: unknown, keys: readonly string[]): string | undefined {
  if (!isNodeRecord(value)) return undefined
  for (const key of keys) {
    const candidate = value[key]
    if (typeof candidate === "string") return candidate
  }
  return undefined
}

export function documentNodeText(value: unknown): string {
  const chunks: string[] = []
  const pending: unknown[] = Array.isArray(value) ? [...value].reverse() : [value]
  while (pending.length > 0) {
    const current = pending.pop()
    if (typeof current === "string") { chunks.push(current); continue }
    if (!isNodeRecord(current)) continue
    if (typeof current.text === "string") { chunks.push(current.text); continue }
    const children = nodeChildren(current)
    for (let index = children.length - 1; index >= 0; index -= 1) pending.push(children[index])
  }
  return chunks.join("")
}

/** Allocate collision-free IDs for a fragment without changing opaque metadata. */
export function freshenFragmentIds<T>(value: T, existingIds: Iterable<string>): T {
  const used = new Set(existingIds)
  const visit = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(visit)
    if (!isNodeRecord(node)) return node
    if (typeof node.text === "string") {
      if (typeof node.id !== "string") return node
      const id = uniqueNodeId(used)
      used.add(id)
      return { ...node, id }
    }
    if (!nodeType(node) || !Array.isArray(node.children)) return node
    const id = uniqueNodeId(used)
    used.add(id)
    return { ...node, id, children: node.children.map(visit) }
  }
  return visit(value) as T
}
