/**
 * Returns whether a top-level navigation remains inside the renderer that
 * Electron intentionally loaded.  HTTP renderers are compared by origin so
 * SPA routes (including query/hash changes) remain usable.  Packaged file
 * renderers are compared by pathname because all file:// URLs share a null
 * origin.
 */
export function isTrustedRendererNavigation(url: string, trustedUrl: string): boolean {
  try {
    const candidate = new URL(url)
    const trusted = new URL(trustedUrl)
    if (candidate.protocol !== trusted.protocol) return false
    if (candidate.protocol === "file:") return candidate.pathname === trusted.pathname
    return candidate.origin === trusted.origin
  } catch {
    return false
  }
}

/** Only ordinary web URLs may be handed to the user's external browser. */
export function externalHttpUrl(url: string): string | null {
  try {
    const parsed = new URL(url)
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.toString() : null
  } catch {
    return null
  }
}
