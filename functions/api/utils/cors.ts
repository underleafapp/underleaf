const ALLOWED_METHODS = "GET, POST, OPTIONS, DELETE, PUT, PATCH"

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": ALLOWED_METHODS,
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
}

export function isAllowedOrigin(origin?: string | null): boolean {
  if (!origin || origin === "*") return false
  try {
    const url = new URL(origin)
    if (url.hostname === "localhost" || url.hostname === "127.0.0.1") return true
    if (url.hostname === "underleaf.xyz" || url.hostname.endsWith(".underleaf.xyz")) return true
    if (url.hostname.endsWith(".pages.dev")) return true
    if (url.protocol === "app:" || url.protocol === "file:") return true
  } catch {
    return false
  }
  return false
}

export function getCorsHeaders(requestOrigin?: string | null): Record<string, string> {
  const origin = requestOrigin && requestOrigin.trim() !== "" && requestOrigin !== "*"
    ? requestOrigin
    : "*"
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": ALLOWED_METHODS,
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  }
}

export const json = (data: unknown, status = 200, headers?: Record<string, string>) => {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders, ...headers },
  })
}
