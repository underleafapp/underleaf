import type { Block } from "@/types/block"
import type { ChangeRecord } from "@/components/change-diff"

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== typeof b) return false
  if (a === null || b === null) return a === b
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false
    return a.every((v, i) => deepEqual(v, b[i]))
  }
  if (typeof a === "object" && typeof b === "object") {
    if (Array.isArray(a) !== Array.isArray(b)) return false
    const aKeys = Object.keys(a as Record<string, unknown>).sort()
    const bKeys = Object.keys(b as Record<string, unknown>).sort()
    if (aKeys.length !== bKeys.length) return false
    if (aKeys.some((k, i) => k !== bKeys[i])) return false
    return aKeys.every(k => deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
  }
  return a === b
}

export function computeChanges(snapshot: Block[], current: Block[]): ChangeRecord[] {
  const oldMap = new Map(snapshot.map(b => [b.id, b]))
  const newMap = new Map(current.map(b => [b.id, b]))
  const changes: ChangeRecord[] = []

  for (const [id, block] of oldMap) {
    if (!newMap.has(id)) {
      changes.push({ id: crypto.randomUUID(), operation: "removed", blockId: id, blockType: block.type, blockName: block.name, before: block })
    }
  }

  for (const [id, block] of newMap) {
    if (!oldMap.has(id)) {
      changes.push({ id: crypto.randomUUID(), operation: "added", blockId: id, blockType: block.type, blockName: block.name, after: block })
    }
  }

  for (const [id, block] of newMap) {
    const old = oldMap.get(id)
    if (old && !deepEqual(old.data, block.data)) {
      changes.push({ id: crypto.randomUUID(), operation: "modified", blockId: id, blockType: block.type, blockName: block.name, before: old, after: block })
    }
  }

  const stableIds = snapshot.reduce<string[]>((acc, b) => {
    const nb = newMap.get(b.id)
    if (nb && deepEqual(b.data, nb.data)) acc.push(b.id)
    return acc
  }, [])
  const stableSet = new Set(stableIds)
  const currentStableIds = current.reduce<string[]>((acc, b) => {
    if (stableSet.has(b.id)) acc.push(b.id)
    return acc
  }, [])
  if (stableIds.length > 0 && stableIds.join(",") !== currentStableIds.join(",")) {
    changes.push({
      id: crypto.randomUUID(),
      operation: "reordered",
      blockId: "__root__",
      blockType: "section",
      blockName: "Blocks",
    })
  }

  return changes
}
