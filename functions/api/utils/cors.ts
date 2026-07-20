const ALLOWED_ORIGINS = [
  "https://underleaf.xyz",
  "http://localhost:5173",
]

export function getCorsHeaders(origin?: string | null): Record<string, string> {
  const isPreviewDomain = typeof origin === "string" && /^https:\/\/[a-z0-9-]+\.pages\.dev$/.test(origin)
  const isAllowed = typeof origin === "string" && (ALLOWED_ORIGINS.includes(origin) || isPreviewDomain)

  return {
    "Access-Control-Allow-Origin": isAllowed ? origin : "https://underleaf.xyz",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  }
}

export const corsHeaders = getCorsHeaders()

export const json = (data: unknown, status = 200, headers?: Record<string, string>, request?: Request) => {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...getCorsHeaders(request?.headers.get("Origin")), ...headers },
  })
}
