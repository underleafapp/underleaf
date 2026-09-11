// Electron's defaultSession uses Chromium's credentialed CORS enforcement. The
// Pages API currently echoes Access-Control-Allow-Origin but does not emit
// Access-Control-Allow-Credentials, so the desktop renderer's credentialed
// agent requests fail even though the same requests work in Tauri's WKWebView.
// Keep this workaround at the Electron session boundary; the web bundle and
// unrelated network traffic must never see these mutations.
export const API_HOSTS = new Set(["underleaf.xyz", "127.0.0.1:8788", "localhost:8788"])

/**
 * RF-095 removal gate. The patch can be removed only after the upstream API
 * has been verified to emit credentialed CORS and the shipped Electron line
 * is at least the validated minimum. An unknown version is never considered
 * safe to remove the patch.
 */
export const CORS_PATCH_REMOVAL_GATE = {
  minimumElectronVersion: "43.3.0",
  upstreamRequirement: "API responses include origin-matched ACAO and ACAC=true for every desktop renderer origin",
} as const

export const CORS_PATCH_PLATFORM_CONSTRAINT =
  "Electron defaultSession Chromium enforces credentialed CORS for renderer fetches; the API currently omits ACAC"

export interface CorsPatchRemovalCheck {
  upstreamCredentialedCorsVerified: boolean
  runningElectronVersion: string
  minimumElectronVersion?: string
}

function parsedVersion(raw: string): [number, number, number] | null {
  const match = /^(\d+)\.(\d+)\.(\d+)/u.exec(raw)
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null
}

export function isCorsPatchRemovalReady(check: CorsPatchRemovalCheck): boolean {
  if (!check.upstreamCredentialedCorsVerified) return false
  const current = parsedVersion(check.runningElectronVersion)
  const minimum = parsedVersion(check.minimumElectronVersion ?? CORS_PATCH_REMOVAL_GATE.minimumElectronVersion)
  if (!current || !minimum) return false
  for (let index = 0; index < current.length; index += 1) {
    if (current[index] !== minimum[index]) return current[index] > minimum[index]
  }
  return true
}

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
  removalCheck?: CorsPatchRemovalCheck
}

export function patchApiCors(session: SessionPort, options: SessionPolicyOptions = {}): void {
  if (options.removalCheck && isCorsPatchRemovalReady(options.removalCheck)) return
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
    for (const key of Object.keys(headers)) {
      if (key.toLowerCase() === "access-control-allow-origin" || key.toLowerCase() === "access-control-allow-credentials") {
        delete headers[key]
      }
    }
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
