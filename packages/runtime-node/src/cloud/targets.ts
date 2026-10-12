import type { DocumentTarget } from "@underleaf/contracts/agent/targets"
import { RuntimeError } from "../errors"

type CloudTarget = Extract<DocumentTarget, { kind: "cloud" }>

/** Local connection names select credentials; the server exposes the personal collection. */
export function cloudWireTarget(target: CloudTarget): CloudTarget {
  return { ...target, profile: "personal" }
}

export function connectionTarget(target: DocumentTarget, profile: string, documentId?: string): CloudTarget {
  if (target.kind !== "cloud" || target.profile !== "personal" || documentId !== undefined && target.documentId !== documentId) {
    throw new RuntimeError("WRONG_TARGET", "The server returned a document outside the selected cloud target.")
  }
  return { ...target, profile }
}

export function connectionResult<T extends { target?: DocumentTarget }>(result: T, profile: string, documentId?: string): T {
  return result.target ? { ...result, target: connectionTarget(result.target, profile, documentId) } : result
}
