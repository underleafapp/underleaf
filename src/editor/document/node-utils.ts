// The structural helpers are the codec package's (one implementation); the editor adds the one below.
import { isNodeRecord, nodeChildren, nodeId } from "@underleaf/document-export/node-utils"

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
