const DEFAULT_AXIOM_API = "https://api.axiom.co"

export interface AxiomEvent {
  _time: string
  type?: string
  level?: string
  message?: string
  traceId?: string
  spanId?: string
  parentSpanId?: string
  name?: string
  status?: string
  durationMs?: number
  method?: string
  path?: string
  userId?: string
  environment?: string
  attributes?: Record<string, unknown>
  [key: string]: unknown
}

export async function ingestToAxiom(
  dataset: string,
  token: string,
  events: AxiomEvent[],
  apiUrl?: string,
): Promise<boolean> {
  if (events.length === 0) return false
  const baseUrl = apiUrl || DEFAULT_AXIOM_API
  try {
    const serialized = events.map((event) => {
      try {
        return JSON.stringify(event)
      } catch {
        // One unserializable event (e.g. a circular attribute) must not drop
        // the whole batch. Substitute a minimal, searchable event in its place.
        return JSON.stringify({
          _time: typeof event._time === "string" ? event._time : new Date().toISOString(),
          type: event.type ?? "log",
          level: event.level ?? "error",
          message: "[unserializable log event dropped]",
          ...(typeof event.traceId === "string" ? { traceId: event.traceId } : {}),
        })
      }
    })
    const response = await fetch(`${baseUrl}/v1/ingest/${dataset}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: `[${serialized.join(",")}]`,
    })
    if (!response.ok) {
      const text = await response.text()
      console.error(`[axiom] ingest failed: ${response.status} ${text}`)
      return false
    }
    return true
  } catch (err) {
    console.error("[axiom] ingest error:", err)
    return false
  }
}
