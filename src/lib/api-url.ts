
const DEFAULT_API_BASE = "https://underleaf.xyz"

/** API requests are first-party, so they use the same-origin cookie policy. */
export function getApiCredentials(): RequestCredentials {
  return "same-origin"
}

export function getApiUrl(path: string): string {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`

  const origin = (typeof window !== "undefined" && window.location?.origin && window.location.origin !== "null")
    ? window.location.origin
    : DEFAULT_API_BASE
  return `${origin}${normalizedPath}`
}

/** Persisted uploads use portable API paths; resolve them against the API origin. */
export function resolveUploadUrl(url: string): string {
  return url.startsWith('/api/uploads/') ? getApiUrl(url) : url;
}
