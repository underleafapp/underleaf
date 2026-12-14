/**
 * Keeps analytics anonymous: an event may say which screen was open and which
 * feature was used, never which document. In the app a document's address
 * holds its path (`/live/file:<path>`), and a window's title is the document's
 * name, so addresses lose their query, hash and document part, and titles,
 * full referrers and clicked-element text are dropped before anything is sent.
 */

type Properties = Record<string, unknown>
interface Event { properties?: Properties; $set?: Properties; $set_once?: Properties }

const DROPPED = new Set([
  "title", "$title",
  "$referrer", "$initial_referrer",
  "$el_text", "$elements", "$elements_chain",
  "$raw_user_agent",
])

/** An address with no query, hash, or document: `underleaf://localhost/live/:document`. */
export function anonymousUrl(value: string): string {
  const hidden = (path: string) => path.replace(/\/live\/.*/, "/live/:document")
  try {
    const url = new URL(value)
    if (url.protocol === "file:") return "file:"
    return `${url.protocol}//${url.host}${hidden(url.pathname)}`
  } catch {
    return hidden(value.split(/[?#]/)[0] ?? "")
  }
}

function anonymousProperties(properties: Properties | undefined): Properties | undefined {
  if (!properties) return properties
  const result: Properties = {}
  for (const [key, value] of Object.entries(properties)) {
    if (DROPPED.has(key)) continue
    result[key] = typeof value === "string" && /(url|pathname)$/i.test(key) ? anonymousUrl(value) : value
  }
  return result
}

export function anonymousEvent<T extends Event | null>(event: T): T {
  if (!event) return event
  return {
    ...event,
    properties: anonymousProperties(event.properties),
    ...(event.$set ? { $set: anonymousProperties(event.$set) } : {}),
    ...(event.$set_once ? { $set_once: anonymousProperties(event.$set_once) } : {}),
  }
}
