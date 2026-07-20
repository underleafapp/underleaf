interface UpdateManifest {
  version: string
  notes: string
  pub_date: string
  platforms: {
    "darwin-aarch64": {
      url: string
      signature: string
    }
  }
}

interface Env {
  RELEASES_BUCKET: R2Bucket
}

export const onRequest: PagesFunction<Env> = async (context) => {
  const { request, env } = context

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204 })
  }

  try {
    const obj = await env.RELEASES_BUCKET.get("latest.json")
    if (!obj) {
      return new Response(JSON.stringify({ error: "No update manifest found" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      })
    }

    const manifest: UpdateManifest = await obj.json()
    return new Response(JSON.stringify(manifest), {
      headers: { "Content-Type": "application/json" },
    })
  } catch (err) {
    return new Response(JSON.stringify({ error: "Update check failed" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    })
  }
}
