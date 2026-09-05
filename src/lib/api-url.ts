import { isDesktop } from "./desktop-env"

const DEFAULT_API_BASE = "https://underleaf.xyz"

export function getApiUrl(path: string): string {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`

  if (isDesktop()) {
    const baseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined) || DEFAULT_API_BASE
    return `${baseUrl.replace(/\/$/, "")}${normalizedPath}`
  }

  const origin = (typeof window !== "undefined" && window.location?.origin && window.location.origin !== "null")
    ? window.location.origin
    : DEFAULT_API_BASE
  return `${origin}${normalizedPath}`
}
