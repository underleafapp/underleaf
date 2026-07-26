import { getCorsHeaders } from "../utils/cors"

interface Env {
  AGENT_SESSIONS: KVNamespace
}

const corsHeaders = getCorsHeaders()
const ANON_DOWNLOAD_LIMIT = 2

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { env, request } = context

  const ip = request.headers.get("CF-Connecting-IP") || request.headers.get("x-forwarded-for") || "unknown"

  const key = `download:${ip}`
  const countStr = await env.AGENT_SESSIONS.get(key)
  const count = parseInt(countStr || "0", 10)

  if (count >= ANON_DOWNLOAD_LIMIT) {
    return new Response(JSON.stringify({ allowed: false, remaining: 0 }), {
      headers: { "Content-Type": "application/json", ...corsHeaders },
    })
  }

  await env.AGENT_SESSIONS.put(key, String(count + 1))

  return new Response(JSON.stringify({ allowed: true, remaining: ANON_DOWNLOAD_LIMIT - count - 1 }), {
    headers: { "Content-Type": "application/json", ...corsHeaders },
  })
}
