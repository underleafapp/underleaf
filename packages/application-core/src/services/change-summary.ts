import type { ChangeSet } from "@underleaf/contracts/agent/results"

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`

/**
 * One line describing a change for version history, such as
 * "Added 2 blocks, edited 1 block; changed title". The caller's reason wins.
 */
export function summarizeChange(changes: ChangeSet, reason?: string): string {
  if (reason?.trim()) return reason.trim()
  const parts: string[] = []
  if (changes.inserted.length) parts.push(`added ${plural(changes.inserted.length, "block")}`)
  if (changes.updated.length) parts.push(`edited ${plural(changes.updated.length, "block")}`)
  if (changes.removed.length) parts.push(`removed ${plural(changes.removed.length, "block")}`)
  const metadata = changes.metadata ?? []
  const text = [parts.join(", "), metadata.length ? `changed ${metadata.join(" and ")}` : ""].filter(Boolean).join("; ")
  return text ? text[0].toUpperCase() + text.slice(1) : "No content changes"
}
