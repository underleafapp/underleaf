import { getSessionUser } from "../utils/auth"

interface Env {
  DB: D1Database
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env, request } = context
  const result = await getSessionUser(request, env)
  if (!result) {
    return new Response(JSON.stringify({ user: null }), {
      headers: { "Content-Type": "application/json" },
    })
  }
  return new Response(JSON.stringify({ user: result.user }), {
    headers: { "Content-Type": "application/json" },
  })
}
