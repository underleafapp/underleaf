interface Env {
  DB: D1Database
  GOOGLE_CLIENT_ID: string
  GOOGLE_REDIRECT_URI: string
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env } = context

  const state = crypto.randomUUID()
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: env.GOOGLE_REDIRECT_URI,
    response_type: "code",
    scope: "openid email profile",
    state,
    access_type: "offline",
    prompt: "consent",
  })

  const url = `https://accounts.google.com/o/oauth2/v2/auth?${params}`

  return new Response(null, {
    status: 302,
    headers: {
      Location: url,
      "Set-Cookie": `auth_state=${state}; Path=/; HttpOnly; SameSite=Lax; Max-Age=600`,
    },
  })
}
