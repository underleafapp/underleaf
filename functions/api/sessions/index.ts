interface Env {
  AGENT_SESSIONS: KVNamespace
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env } = context
  try {
    const listResult = await env.AGENT_SESSIONS.list({ limit: 50 })
    const sessions = []
    
    // Fetch values to get the title
    const keys = listResult.keys.slice(0, 20)
    const fetches = keys.map(k => env.AGENT_SESSIONS.get(k.name, "json"))
    const results = await Promise.all(fetches)
    
    for (let i = 0; i < keys.length; i++) {
      const data = results[i] as any
      if (data) {
        sessions.push({
          id: data.id || keys[i].name,
          title: data.title || "Untitled Session",
        })
      }
    }
    
    return new Response(JSON.stringify(sessions), {
      headers: { "Content-Type": "application/json" },
    })
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), { status: 500 })
  }
}
