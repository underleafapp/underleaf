import type { NativeDocumentState } from "./operations"

/** The names new documents get before anyone names them: "Untitled", "Untitled 3", "Untitled document". */
export function isPlaceholderTitle(title: string): boolean {
  return /^untitled(?: document)?(?: \d+)?$/i.test(title.trim())
}

/**
 * A document has two titles: its name (`title`, shown in lists and the
 * editor's header) and the printed title in the front matter. People and
 * agents mean one thing by "the title", so a change to either one carries
 * over to the other when the other is unset, the default, or was equal.
 */
export function withSyncedTitle(next: NativeDocumentState, changed: "title" | "frontMatter", previous?: NativeDocumentState): NativeDocumentState {
  const frontMatter = next.publishing.frontMatter
  if (changed === "title") {
    if (!frontMatter?.title?.trim() || !next.title.trim()) return next
    return { ...next, publishing: { ...next.publishing, frontMatter: { ...frontMatter, title: next.title } } }
  }
  const printed = frontMatter?.title?.trim()
  const before = previous?.publishing.frontMatter?.title?.trim()
  if (!printed || printed === before) return next
  const name = next.title.trim()
  return !name || isPlaceholderTitle(name) || name === before ? { ...next, title: printed } : next
}
