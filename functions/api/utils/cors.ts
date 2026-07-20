const ALLOWED_ORIGINS = [
  "https://underleaf.xyz",
  "https://www.underleaf.xyz",
  "http://localhost:5173",
  "http://localhost:8788",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:8788",
  "tauri://localhost",
  "http://tauri.localhost",
  "https://tauri.localhost",
]

export function getCorsHeaders(origin?: string | null): Record<string, string> {
  const isPreviewDomain = typeof origin === "string" && /^https:\/\/[a-z0-9-]+\.pages\.dev$/.test(origin)
  const isAllowed = typeof origin === "string" && (ALLOWED_ORIGINS.includes(origin) || isPreviewDomain)

  const allowedOrigin = isAllowed && origin ? origin : "https://underleaf.xyz"

  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Credentials": "true",
  }
}

export const corsHeaders = getCorsHeaders()

export const json = (data: unknown, status = 200, headers?: Record<string, string>, request?: Request) => {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...getCorsHeaders(request?.headers.get("Origin")),
      ...headers,
    },
  })
}
