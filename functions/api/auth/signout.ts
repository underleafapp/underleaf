import { deleteSession } from "../utils/auth"
import { json } from "../utils/cors"

interface Env {
  DB: D1Database
}

function parseCookies(header: string | null): Record<string, string> {
  if (!header) return {}
  const cookies: Record<string, string> = {}
  for (const part of header.split(";")) {
    const eq = part.indexOf("=")
    if (eq === -1) continue
    const name = part.slice(0, eq).trim()
    const value = part.slice(eq + 1).trim()
    cookies[name] = value
  }
  return cookies
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { env, request } = context
  const cookie = parseCookies(request.headers.get("Cookie"))
  const sessionId = cookie["__session"]
  if (sessionId) {
    await deleteSession(env.DB, sessionId)
  }
  return json({ ok: true }, 200, {
    "Set-Cookie": "__session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0",
  })
}

export const onRequestOptions: PagesFunction<Env> = async () => {
  return new Response(null, {
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    },
  })
}
