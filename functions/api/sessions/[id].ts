interface Env {
  AGENT_SESSIONS: KVNamespace
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env, params } = context
  const id = params.id as string
  
  try {
    const data = await env.AGENT_SESSIONS.get(id, "json")
    if (!data) {
      return new Response("Not found", { status: 404 })
    }
    return new Response(JSON.stringify(data), {
      headers: { "Content-Type": "application/json" },
    })
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), { status: 500 })
  }
}
