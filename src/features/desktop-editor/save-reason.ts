/**
 * A one-off description for the next save of the open document, shown in its version history: a restore from
 * the History panel is written as one, not folded into "Edited in the editor".
 */
let pending: string | undefined

export function describeNextSave(summary: string): void {
  pending = summary
}

export function takeSaveReason(): string | undefined {
  const summary = pending
  pending = undefined
  return summary
}
