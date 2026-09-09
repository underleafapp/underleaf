/** Keep useful compiler messages and node locations within the V3 wire limits. */
export function formatAgentCompileDiagnostics(result: { success: boolean; error?: string; diagnostics?: unknown[] }): string[] {
  const messages = (result.diagnostics ?? []).map((diagnostic) => {
    if (typeof diagnostic === "string") return diagnostic
    if (diagnostic && typeof diagnostic === "object") {
      const value = diagnostic as Record<string, unknown>
      const location = typeof value.blockId === "string" ? ` [node ${value.blockId}]` : typeof value.range === "string" ? ` [${value.range}]` : ""
      if (typeof value.message === "string") return `${typeof value.severity === "string" ? value.severity + ": " : ""}${value.message}${location}`
    }
    return ""
  }).filter(Boolean)
  if (!result.success) messages.unshift(result.error || "PDF compilation failed.")
  return [...new Set(messages)].slice(0, 100).map((message) => message.slice(0, 10_000))
}
