// The structural helpers are the codec package's (one implementation); the editor adds the two below.
import { isNodeRecord, nodeChildren, nodeId, type DocumentNodeRecord } from "@underleaf/document-export/node-utils"

export {
  documentNodeText,
  firstNodeString,
  freshenFragmentIds,
  isNodeRecord,
  nodeChildren,
  nodeId,
  nodeType,
  uniqueNodeId,
  type DocumentNodeRecord,
} from "@underleaf/document-export/node-utils"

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

/** Deep-clone JSON-shaped editor data and replace every string identity. */
export function cloneTreeWithFreshIds(
  value: unknown,
  createId: () => string = () => crypto.randomUUID(),
): unknown {
  type Assign = (next: unknown) => void
  type Frame = { source: unknown; assign: Assign; freshId?: boolean }
  let result: unknown
  const pending: Frame[] = [{ source: value, assign: (next) => { result = next } }]

  while (pending.length > 0) {
    const frame = pending.pop()
    if (!frame) continue
    if (frame.freshId) {
      frame.assign(createId())
      continue
    }
    if (Array.isArray(frame.source)) {
      const next = new Array<unknown>(frame.source.length)
      frame.assign(next)
      for (let index = frame.source.length - 1; index >= 0; index -= 1) {
        pending.push({ source: frame.source[index], assign: (child) => { next[index] = child } })
      }
      continue
    }
    if (!isNodeRecord(frame.source)) {
      frame.assign(frame.source)
      continue
    }
    const next: DocumentNodeRecord = {}
    frame.assign(next)
    const entries = Object.entries(frame.source)
    for (let index = entries.length - 1; index >= 0; index -= 1) {
      const [key, child] = entries[index]
      pending.push({
        source: child,
        assign: (cloned) => { next[key] = cloned },
        freshId: key === "id" && typeof child === "string",
      })
    }
  }

  return result
}
