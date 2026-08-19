import type { Block } from "@/types/block"

type RetainedPreviewSource = () => Iterable<string>

const retainedSources = new Set<RetainedPreviewSource>()
const revokedUrls = new Set<string>()
const MAX_TRACKED_REVOKED_URLS = 4096

export function isOwnedPreviewUrl(value: unknown): value is string {
  return typeof value === "string" && value.startsWith("blob:")
}

export function blockPreviewUrls(blocks: Iterable<Block>): Set<string> {
  const urls = new Set<string>()
  for (const block of blocks) {
    const preview = (block.data as { preview?: unknown } | undefined)?.preview
    if (isOwnedPreviewUrl(preview)) urls.add(preview)
  }
  return urls
}

export function registerRetainedPreviewSource(source: RetainedPreviewSource): () => void {
  retainedSources.add(source)
  return () => {
    retainedSources.delete(source)
  }
}

function isRetained(url: string): boolean {
  for (const source of retainedSources) {
    for (const retainedUrl of source()) {
      if (retainedUrl === url) return true
    }
  }
  return false
}

export function releasePreviewUrl(value: unknown): boolean {
  if (!isOwnedPreviewUrl(value) || revokedUrls.has(value) || isRetained(value)) return false
  revokedUrls.add(value)
  if (revokedUrls.size > MAX_TRACKED_REVOKED_URLS) {
    const oldest = revokedUrls.values().next().value
    if (oldest !== undefined) revokedUrls.delete(oldest)
  }
  URL.revokeObjectURL(value)
  return true
}

export function releasePreviewUrls(values: Iterable<unknown>): void {
  for (const value of new Set(values)) releasePreviewUrl(value)
}
