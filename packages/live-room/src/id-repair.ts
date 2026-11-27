import * as Y from "yjs"
import { contentRoot } from "./document"

function shortHash(value: string): string {
  let hash = 0x811c9dc5
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(36)
}

function itemKey(element: Y.XmlText): string {
  const id = element._item?.id
  return id ? `${id.client}:${id.clock}` : "root"
}

/**
 * Concurrent splits, pastes and duplications can merge into two nodes with
 * the same id. The first node in document order keeps it; every other copy
 * gets an id derived from its own Yjs item, so replaying the same updates
 * always produces the same repair. A top-level element with no id gets one
 * the same way (its `from` is ""). Returns the renamed ids.
 */
export function repairDuplicateIds(ydoc: Y.Doc, origin: unknown): { from: string; to: string }[] {
  const seen = new Set<string>()
  const renames: { element: Y.XmlText; from: string; to: string }[] = []
  const root = contentRoot(ydoc)
  const visit = (parent: Y.XmlText) => {
    for (const entry of parent.toDelta() as { insert: unknown }[]) {
      if (!(entry.insert instanceof Y.XmlText)) continue
      const element = entry.insert
      const id = element.getAttribute("id")
      if (id === undefined && parent === root) {
        // A top-level block an editor added without an id (Plate's trailing
        // paragraph after a chart or bibliography) would fail validation and
        // block every save; give it one derived from its Yjs item.
        let next = `n-${shortHash(itemKey(element))}`
        while (seen.has(next)) next = `${next}~`
        renames.push({ element, from: "", to: next })
        seen.add(next)
      } else if (typeof id === "string") {
        if (seen.has(id)) {
          let next = `${id}~${shortHash(itemKey(element))}`
          while (seen.has(next)) next = `${next}~`
          renames.push({ element, from: id, to: next })
          seen.add(next)
        } else seen.add(id)
      }
      visit(element)
    }
  }
  visit(root)
  if (renames.length === 0) return []
  ydoc.transact(() => {
    for (const rename of renames) rename.element.setAttribute("id", rename.to as never)
  }, origin)
  return renames.map(({ from, to }) => ({ from, to }))
}
