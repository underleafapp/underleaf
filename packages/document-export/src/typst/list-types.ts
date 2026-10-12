import type { TElement } from "platejs"

export function isListNode(node: TElement): boolean {
  const record = node as Record<string, unknown>
  return (typeof record.listStyleType === "string" && record.listStyleType.length > 0)
    || record.type === "li"
    || record.type === "lic"
}

export function isSameListRun(first: TElement, next: TElement): boolean {
  const firstRecord = first as Record<string, unknown>
  const nextRecord = next as Record<string, unknown>
  return isListNode(next)
    && Number(firstRecord.indent ?? 0) === Number(nextRecord.indent ?? 0)
    && String(firstRecord.listStyleType ?? "disc") === String(nextRecord.listStyleType ?? "disc")
    && !nextRecord.listRestart
    && (firstRecord.listStart === undefined || nextRecord.listStart === undefined || Number(firstRecord.listStart) === Number(nextRecord.listStart))
}
