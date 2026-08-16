export const DEEP_LINK_PROTOCOL = "underleaf"

export interface DeepLink {
  kind: "open" | "new"
  /** Present only for kind === "open"; an encoded local document path. */
  path?: string
}

/**
 * Parses and validates a deep link of the form
 * `underleaf://open?path=<encoded>` or `underleaf://new`. Returns null for
 * anything malformed, a wrong host, or a missing/empty path — callers ignore
 * null rather than crash.
 */
export function parseDeepLink(raw: unknown): DeepLink | null {
  if (typeof raw !== "string" || raw === "") return null
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== `${DEEP_LINK_PROTOCOL}:`) return null
  if (url.host === "new") {
    return { kind: "new" }
  }
  if (url.host === "open") {
    const path = url.searchParams.get("path")
    if (typeof path !== "string" || path.trim() === "") return null
    return { kind: "open", path }
  }
  return null
}
