import { createSession } from "../utils/auth"
import { getCorsHeaders, json } from "../utils/cors"
import { isRateLimited } from "../utils/rate-limit"

interface Env { DB: D1Database }

const PKCE_S256_RE = /^[A-Za-z0-9_-]{43}$/

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")
}

function cors(request: Request): Record<string, string> {
  return { ...getCorsHeaders(request.headers.get("Origin")), "Cache-Control": "no-store" }
}

export const onRequestOptions: PagesFunction<Env> = async (context) => new Response(null, { headers: cors(context.request) })

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const headers = cors(context.request)
  const ip = context.request.headers.get("CF-Connecting-IP") ?? "unknown"
  const limited = await isRateLimited(context.env.DB, ip, 10, 60, "desktop-auth-exchange")
  if (limited.limited) return json({ error: "Too many attempts" }, 429, { ...headers, "Retry-After": String(limited.retryAfter ?? 60) })

  let body: unknown
  try { body = await context.request.json() } catch {
    return json({ error: "Invalid JSON body" }, 400, headers)
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: "Invalid authorization code or verifier" }, 400, headers)
  }
  const { code, verifier } = body as { code?: unknown; verifier?: unknown }
  if (typeof code !== "string" || !PKCE_S256_RE.test(code) || typeof verifier !== "string" || !PKCE_S256_RE.test(verifier)) {
    return json({ error: "Invalid authorization code or verifier" }, 400, headers)
  }

  const challenge = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)))))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "")
  // D1 has no TTL. Keep this bounded without making cleanup availability part
  // of the authentication outcome.
  try {
    await context.env.DB.prepare("DELETE FROM desktop_auth_codes WHERE expires_at <= ?").bind(Date.now()).run()
  } catch {}
  const claimed = await context.env.DB.prepare(
    "DELETE FROM desktop_auth_codes WHERE code_hash = ? AND code_challenge = ? AND expires_at > ? RETURNING user_id",
  ).bind(await sha256Hex(code), challenge, Date.now()).first<{ user_id: string }>()
  if (!claimed) return json({ error: "Authorization code is invalid or expired" }, 401, headers)

  try {
    const { cookie } = await createSession(context.env.DB, claimed.user_id)
    return json({ ok: true }, 200, { ...headers, "Set-Cookie": `${cookie.replace("SameSite=Lax", "SameSite=None")}; Secure` })
  } catch {
    return json({ error: "Unable to create session. Please sign in again." }, 503, headers)
  }
}
