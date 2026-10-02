import { resolveUploadUrl } from './api-url'

export type MediaUrlPolicy = "asset" | "embed"

const SAFE_ASSET_PROTOCOLS = new Set(["http:", "https:", "blob:"])
const SAFE_EMBED_PROTOCOLS = new Set(["http:", "https:"])
const SAFE_DATA_MEDIA_URL = /^data:(?:image|audio|video)\/[a-z0-9.+-]+;base64,[a-z0-9+/=]+$/i
const RELATIVE_URL_ORIGIN = "https://underleaf.invalid"

function hasUnsafeBackslash(value: string): boolean {
  if (value.includes("\\")) return true

  try {
    return decodeURIComponent(value).includes("\\")
  } catch {
    return true
  }
}

function hasPathTraversal(value: string): boolean {
  const path = value.split(/[?#]/, 1)[0] ?? ""
  let decodedPath = path

  // Decode twice so double-encoded dot segments cannot bypass the policy.
  for (let index = 0; index < 2; index += 1) {
    try {
      const nextPath = decodeURIComponent(decodedPath)
      if (nextPath === decodedPath) break
      decodedPath = nextPath
    } catch {
      return true
    }
  }

  return decodedPath.split("/").some((segment) => segment === "..")
}

function isSafeRelativeAssetUrl(value: string): boolean {
  if (value.startsWith("//") || hasUnsafeBackslash(value) || hasPathTraversal(value)) {
    return false
  }

  try {
    return new URL(value, RELATIVE_URL_ORIGIN).origin === RELATIVE_URL_ORIGIN
  } catch {
    return false
  }
}

/**
 * Return a media URL only when it is safe for the requested rendering context.
 * Relative asset URLs and base64 media remain valid for offline/static output;
 * embeds stay restricted to network HTTP(S) URLs.
 */
export function safeMediaUrl(
  value: unknown,
  policy: MediaUrlPolicy = "asset"
): string | undefined {
  if (typeof value !== "string") return undefined

  const raw = value.trim()
  if (!raw) return undefined
  if (hasUnsafeBackslash(raw)) return undefined

  if (policy === "asset" && SAFE_DATA_MEDIA_URL.test(raw)) return raw

  if (policy === "asset" && isSafeRelativeAssetUrl(raw)) return resolveUploadUrl(raw)

  try {
    const parsed = new URL(raw)
    const allowed = policy === "embed" ? SAFE_EMBED_PROTOCOLS : SAFE_ASSET_PROTOCOLS
    return allowed.has(parsed.protocol) ? raw : undefined
  } catch {
    return undefined
  }
}

/** Captions are Plate fragments, but older persisted media may contain text. */
export function mediaCaptionText(caption: unknown): string {
  if (typeof caption === "string") return caption
  if (!Array.isArray(caption)) return ""

  return caption.map(mediaCaptionNodeText).join("")
}

function mediaCaptionNodeText(node: unknown): string {
  if (!node || typeof node !== "object") return ""
  if ("text" in node && typeof node.text === "string") return node.text
  if ("children" in node && Array.isArray(node.children)) {
    return node.children.map(mediaCaptionNodeText).join("")
  }
  return ""
}
