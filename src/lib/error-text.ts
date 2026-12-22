/** What to show for a failed call: the app rejects with plain text, everything else with an `Error`. */
export function errorText(error: unknown): string {
  const text = typeof error === "string" ? error : error instanceof Error ? error.message : String(error)
  return text || "Something went wrong."
}
