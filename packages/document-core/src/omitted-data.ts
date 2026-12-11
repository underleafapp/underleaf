/**
 * Reads hand agents the document's settings, but an embedded image (a cover
 * logo stored as a data URL) can be hundreds of kilobytes of base64 that no
 * agent needs and that blows its read budget. Reads replace such strings with
 * a short marker; writes that echo the marker back keep the stored value.
 */
const OMITTED_PREFIX = "[omitted "
const MIN_ELIDED_LENGTH = 1024

export function omittedDataMarker(value: string): string {
  const kind = /^data:([^;,]+)/.exec(value)?.[1] ?? "data"
  return `${OMITTED_PREFIX}${kind}, ${Math.max(1, Math.round(value.length / 1024))} KB; pass a new data URL to replace it, null to remove it]`
}

export function isOmittedDataMarker(value: unknown): boolean {
  return typeof value === "string" && value.startsWith(OMITTED_PREFIX) && value.endsWith("]")
}

/** A copy of `value` with every long `data:` URL string replaced by a marker. */
export function elideDataUrls<T>(value: T): T {
  if (typeof value === "string") {
    return (value.length >= MIN_ELIDED_LENGTH && value.startsWith("data:") ? omittedDataMarker(value) : value) as T
  }
  if (Array.isArray(value)) return value.map((item) => elideDataUrls(item)) as T
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, elideDataUrls(item)])) as T
  }
  return value
}

/** Drop fields that carry an omitted-data marker, so the stored value is kept. */
export function withoutOmittedMarkers(record: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(record).filter(([, item]) => !isOmittedDataMarker(item)))
}
