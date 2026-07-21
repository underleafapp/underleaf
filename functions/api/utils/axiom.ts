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
    const response = await fetch(`${baseUrl}/v1/datasets/${dataset}/ingest`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "User-Agent": "underleaf/1.0",
      },
      body: JSON.stringify(events),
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
