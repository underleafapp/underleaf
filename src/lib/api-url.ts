import { isDesktop } from "./desktop-env"
import { readClientConfig } from "./runtime-config"

const DEFAULT_API_BASE = "https://underleaf.xyz"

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
