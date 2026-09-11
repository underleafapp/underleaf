// The API only returns `Access-Control-Allow-Origin` (echoed) but never
// `Access-Control-Allow-Credentials`, so Chromium rejects credentialed
// cross-origin fetches (agent chat loads its history with `credentials:
// "include"`). Tauri's WKWebView tolerated this; Electron does not. Patch
// responses from the API host so the desktop app's origin is echoed together
// with credentials support. The web bundle is unaffected.
export const API_HOSTS = new Set(["underleaf.xyz", "127.0.0.1:8788", "localhost:8788"])

/** Removal gate: delete this policy once the API emits credentials CORS for
 * every desktop renderer origin and the minimum Electron release includes
 * that response behavior. Keep the workaround isolated to session policy. */
export const CORS_PATCH_REMOVAL_GATE =
  "Remove after API credentialed CORS is deployed and verified on the minimum Electron release"

export interface HeadersReceivedDetails {
  url: string
  responseHeaders?: Record<string, string[]>
  webContents?: { getURL(): string } | null
}

export type HeadersReceivedCallback = (response: { responseHeaders?: Record<string, string[]> }) => void

export interface SessionPort {
  onHeadersReceived(
    listener: (details: HeadersReceivedDetails, callback: HeadersReceivedCallback) => void,
  ): void
}

export interface SessionPolicyOptions {
  onPatched?: (details: { host: string; origin: string }) => void
}

export function patchApiCors(session: SessionPort, options: SessionPolicyOptions = {}): void {
  session.onHeadersReceived((details, callback) => {
    const request = parseHttpUrl(details.url)
    if (!request || !API_HOSTS.has(request.host) || !request.pathname.startsWith("/api/")) {
      callback({})
      return
    }
    let pageUrl: string | undefined
    try {
      pageUrl = details.webContents?.getURL()
    } catch {
      // The webContents may be mid-teardown; the request must still proceed.
      callback({})
      return
    }
    if (!pageUrl) {
      callback({})
      return
    }
    let page: URL
    try {
      page = new URL(pageUrl)
    } catch {
      callback({})
      return
    }
    if (!isAllowedRendererOrigin(page)) {
      callback({})
      return
    }
    const origin = page.origin
    const headers = { ...details.responseHeaders }
    headers["access-control-allow-origin"] = [origin]
    headers["access-control-allow-credentials"] = ["true"]
    options.onPatched?.({ host: request.host, origin })
    callback({ responseHeaders: headers })
  })
}

/** Keep URL parsing strict: URL.hostname normalizes case, while this policy
 * intentionally treats the allowlist as an exact host contract. */
function parseHttpUrl(raw: string): { host: string; pathname: string } | null {
  const match = /^(https?):\/\/([^/?#]+)(\/[^?#]*)?(?:[?#].*)?$/u.exec(raw)
  if (!match) return null
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    return null
  }
  if (parsed.host !== match[2]) return null
  return { host: match[2], pathname: match[3] ?? "/" }
}

function isAllowedRendererOrigin(url: URL): boolean {
  return url.origin === "https://underleaf.xyz"
    || url.origin === "http://127.0.0.1:5173"
    || url.origin === "http://localhost:5173"
}
