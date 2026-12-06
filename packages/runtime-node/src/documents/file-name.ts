/** A file name from a title: letters, digits, spaces and dashes, never empty. */
export function fileNameForTitle(title: string): string {
  const base = title.normalize("NFC").replace(/[^\p{L}\p{N} _-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 80)
  return base || "Untitled"
}
