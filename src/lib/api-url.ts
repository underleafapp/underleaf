import { isDesktop } from "./desktop-env"
import { readClientConfig } from "./runtime-config"

const DEFAULT_API_BASE = "https://underleaf.xyz"

/**
 * Electron's renderer is served from `file:`/`app:`, so its API origin is
 * cross-origin even though it is a first-party request. Browser requests keep
 * the normal same-origin cookie policy; desktop requests must explicitly send
 * the HttpOnly session cookie.
 */
export function getApiCredentials(): RequestCredentials {
  return isDesktop() ? "include" : "same-origin"
}

export function getApiUrl(path: string): string {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`

  if (isDesktop()) {
    const baseUrl = readClientConfig().apiBaseUrl || DEFAULT_API_BASE
    return `${baseUrl}${normalizedPath}`
  }

  const origin = (typeof window !== "undefined" && window.location?.origin && window.location.origin !== "null")
    ? window.location.origin
    : DEFAULT_API_BASE
  return `${origin}${normalizedPath}`
}

/** Persisted uploads use portable API paths; Electron needs the API origin. */
export function resolveUploadUrl(url: string): string {
  return url.startsWith('/api/uploads/') ? getApiUrl(url) : url;
}
