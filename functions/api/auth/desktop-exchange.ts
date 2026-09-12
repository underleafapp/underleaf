import { createSession } from "../utils/auth"
import { getCorsHeaders, json } from "../utils/response"
import { isRateLimited } from "../utils/rate-limit"
import { parseJsonBody } from "../utils/request"
import type { ApiEnv } from "../types/environment"
import { z } from "zod"

type Env = ApiEnv

const PKCE_S256_RE = /^[A-Za-z0-9_-]{43}$/
const desktopExchangeSchema = z.object({
  code: z.string().regex(PKCE_S256_RE),
  verifier: z.string().regex(PKCE_S256_RE),
})

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")
}

function cors(request: Request): Record<string, string> {
  return { ...getCorsHeaders(request.headers.get("Origin")), "Cache-Control": "no-store" }
}

export const onRequestOptions: PagesFunction<Env> = async (context) => new Response(null, { headers: cors(context.request) })

export async function handleDesktopExchange(request: Request, env: Env): Promise<Response> {
  const headers = cors(request)
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const limited = await isRateLimited(env.DB, ip, 10, 60, "desktop-auth-exchange")
  if (limited.limited) return json({ error: "Too many attempts" }, 429, { ...headers, "Retry-After": String(limited.retryAfter ?? 60) })

  const parsedBody = await parseJsonBody(request, desktopExchangeSchema, 16 * 1024, headers)
  if (!parsedBody.ok) return parsedBody.response
  const { code, verifier } = parsedBody.data

  const challenge = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)))))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "")
  // D1 has no TTL. Keep this bounded without making cleanup availability part
  // of the authentication outcome.
  try {
    await env.DB.prepare("DELETE FROM desktop_auth_codes WHERE expires_at <= ?").bind(Date.now()).run()
  } catch {}
  const claimed = await env.DB.prepare(
    "DELETE FROM desktop_auth_codes WHERE code_hash = ? AND code_challenge = ? AND expires_at > ? RETURNING user_id",
  ).bind(await sha256Hex(code), challenge, Date.now()).first<{ user_id: string }>()
  if (!claimed) return json({ error: "Authorization code is invalid or expired" }, 401, headers)

  try {
    const { cookie } = await createSession(env.DB, claimed.user_id)
    return json({ ok: true }, 200, { ...headers, "Set-Cookie": `${cookie.replace("SameSite=Lax", "SameSite=None")}; Secure` })
  } catch {
    return json({ error: "Unable to create session. Please sign in again." }, 503, headers)
  }
}

/** Pages compatibility adapter for direct endpoint tests and local tooling. */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  return handleDesktopExchange(context.request, context.env)
}
