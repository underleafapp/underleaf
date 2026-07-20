import { isTauri } from "./is-tauri"

const DEFAULT_API_BASE = "https://underleaf.xyz"

export function getApiUrl(path: string): string {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`

  if (isTauri()) {
    const baseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined) || DEFAULT_API_BASE
    return `${baseUrl.replace(/\/$/, "")}${normalizedPath}`
  }

  // On the website, return relative path so website functionality is completely unchanged
  return normalizedPath
}
