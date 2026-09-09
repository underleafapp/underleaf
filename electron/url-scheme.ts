export const DEEP_LINK_PROTOCOL = "underleaf"

export interface DeepLink {
  kind: "open" | "new" | "auth"
  /** Present only for kind === "open"; an encoded local document path. */
  path?: string
  /** Present only for kind === "auth"; opaque callback code and CSRF state. */
  code?: string
  state?: string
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
  if (url.host === "auth") {
    const code = url.searchParams.get("code")
    const state = url.searchParams.get("state")
    if (
      typeof code !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(code)
      || typeof state !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(state)
    ) return null
    return { kind: "auth", code, state }
  }
  return null
}
