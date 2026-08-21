const ALLOWED_METHODS = "GET, POST, OPTIONS, DELETE, PUT, PATCH"

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": ALLOWED_METHODS,
  "Access-Control-Allow-Headers": "Content-Type, x-user-id, x-user-plan, x-permission, Authorization",
}

export function getCorsHeaders(requestOrigin?: string | null): Record<string, string> {
  const origin = requestOrigin || "*"
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": ALLOWED_METHODS,
    "Access-Control-Allow-Headers": "Content-Type, x-user-id, x-user-plan, x-permission, Authorization",
  }
}

export const json = (data: unknown, status = 200, headers?: Record<string, string>) => {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders, ...headers },
  })
}
