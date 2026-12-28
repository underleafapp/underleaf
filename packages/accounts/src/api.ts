import type { Env, Network } from "./platform"
import { ApiError, errorResponse, json } from "./http"
import { finishGoogleSignIn, publicUser, requireUser, signOut, startGoogleSignIn } from "./auth"
import { createShare, deleteShare, listShares, readShare, updateShare } from "./shares"
import { cleanShareCopies } from "./share-copies"
import { isRateLimited } from "./rate-limit"

export type { Env, Network } from "./platform"

/**
 * The website's whole API (`worker/index.ts`): sign-in, the account and share links.
 *
 *   GET    /api/auth/google      Google sign-in (?return=/path, or ?app_port=&app_state= for the app and CLI)
 *   GET    /api/auth/callback    Google comes back here
 *   GET    /api/auth/me          who is signed in
 *   POST   /api/auth/signout     sign this browser or app out
 *   DELETE /api/account          delete the account and turn its links off
 *   GET    /api/shares           your share links
 *   POST   /api/shares           publish a document: { document, title? }
 *   GET    /api/shares/:id       a shared document (anyone with the link)
 *   PUT    /api/shares/:id       publish a newer copy behind the same link
 *   DELETE /api/shares/:id       turn the link off
 */
export async function handleApi(request: Request, env: Env, network: Network = { fetch: (input, init) => fetch(input, init) }): Promise<Response> {
  const url = new URL(request.url)
  const path = url.pathname.replace(/\/+$/, "")
  const method = request.method
  try {
    if (path.startsWith("/api/auth/") && method === "GET" && path !== "/api/auth/me") {
      const ip = request.headers.get("CF-Connecting-IP") ?? "local"
      const { limited } = await isRateLimited(env.DB, ip, 30, 60, "auth")
      if (limited) throw new ApiError(429, "rate_limited", "Too many sign-in attempts. Wait a minute and try again.", { "Retry-After": "60" })
    }
    if (path === "/api/auth/google" && method === "GET") return await startGoogleSignIn(request, env)
    if (path === "/api/auth/callback" && method === "GET") return await finishGoogleSignIn(request, env, network)
    if (path === "/api/auth/me" && method === "GET") return json({ user: publicUser((await requireUser(request, env)).user) })
    if (path === "/api/auth/signout" && method === "POST") return await signOut(request, env)
    if (path === "/api/account" && method === "DELETE") {
      const signed = await requireUser(request, env)
      const now = Date.now()
      await env.DB.batch([
        env.DB.prepare("DELETE FROM shares WHERE owner_id = ?").bind(signed.user.id),
        env.DB.prepare("UPDATE sessions SET deleted_at = ? WHERE user_id = ? AND deleted_at IS NULL").bind(now, signed.user.id),
        env.DB.prepare("UPDATE api_tokens SET deleted_at = ? WHERE user_id = ? AND deleted_at IS NULL").bind(now, signed.user.id),
        env.DB.prepare("UPDATE users SET deleted_at = ?, email = 'deleted+' || id || '@underleaf.invalid', name = NULL, avatar_url = NULL, google_sub = NULL WHERE id = ?").bind(now, signed.user.id),
      ])
      await cleanShareCopies(env, 100)
      return await signOut(request, env, now)
    }
    if (path === "/api/shares") {
      if (method === "GET") return await listShares(request, env)
      if (method === "POST") return await createShare(request, env)
    }
    const match = /^\/api\/shares\/([^/]+)$/.exec(path)
    if (match) {
      // Ids are letters and digits: nothing to decode, and a stray "%" is simply not found.
      const id = match[1]!
      if (method === "GET") return await readShare(request, env, id)
      if (method === "PUT") return await updateShare(request, env, id)
      if (method === "DELETE") return await deleteShare(request, env, id)
    }
    throw new ApiError(404, "not_found", "No such endpoint.")
  } catch (error) {
    if (error instanceof ApiError) return errorResponse(error)
    console.error("[api]", error)
    return errorResponse(new ApiError(500, "internal", "Something went wrong on the server."))
  }
}
