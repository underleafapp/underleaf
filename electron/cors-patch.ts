// The API only returns `Access-Control-Allow-Origin` (echoed) but never
// `Access-Control-Allow-Credentials`, so Chromium rejects credentialed
// cross-origin fetches (agent chat loads its history with `credentials:
// "include"`). Tauri's WKWebView tolerated this; Electron does not. Patch
// responses from the API host so the desktop app's origin is echoed together
// with credentials support. The web bundle is unaffected.
export const API_HOSTS = new Set(["underleaf.xyz", "127.0.0.1:8788", "localhost:8788"])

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

export function patchApiCors(session: SessionPort): void {
  session.onHeadersReceived((details, callback) => {
    if (!API_HOSTS.has(details.url.split("/")[2] ?? "")) {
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
    let origin: string
    try {
      origin = new URL(pageUrl).origin
    } catch {
      callback({})
      return
    }
    const headers = { ...details.responseHeaders }
    headers["access-control-allow-origin"] = [origin]
    headers["access-control-allow-credentials"] = ["true"]
    callback({ responseHeaders: headers })
  })
}
