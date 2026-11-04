import type { MiddlewareHandler } from "hono"
import { getCorsHeaders } from "../utils/response"
import type { ApiHonoEnv } from "../types/hono"

function withCors(response: Response, origin: string | null): Response {
  // A WebSocket upgrade can't be rebuilt; the socket belongs to the original response.
  if (response.status === 101) return response
  const headers = new Headers(response.headers)
  for (const [name, value] of Object.entries(getCorsHeaders(origin))) {
    if (!headers.has(name)) headers.set(name, value)
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

/**
 * Credentialed-origin CORS and preflight policy for API routes. Endpoint
 * modules retain their direct OPTIONS exports for source compatibility, but
 * production OPTIONS requests are answered exactly once here.
 */
export const cors: MiddlewareHandler<ApiHonoEnv> = async (c, next) => {
  const origin = c.req.header("Origin") ?? null
  if (c.req.method === "OPTIONS") {
    c.res = new Response(null, { headers: getCorsHeaders(origin) })
    return
  }
  await next()
  c.res = withCors(c.res, origin)
}

export { withCors }
