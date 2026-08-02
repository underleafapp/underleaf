// Serves desktop release artifacts (DMGs) referenced by the update manifest.
// The releases bucket is private (public access disabled), so downloads are
// proxied through this endpoint instead of a public R2 URL.

const SAFE_KEY_RE = /^[\w.-]+$/

interface Env {
  RELEASES_BUCKET: R2Bucket
}

export const onRequestOptions: PagesFunction<Env> = async () => {
  return new Response(null, { status: 204 })
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env, params } = context

  const key = params.file as string
  // "latest" is a static route (latest.ts); reject it here as defense in
  // depth, and reject anything that isn't a plain artifact file name.
  if (!key || key === "latest" || !SAFE_KEY_RE.test(key)) {
    return new Response(JSON.stringify({ error: "Invalid file name" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    })
  }

  try {
    const obj = await env.RELEASES_BUCKET.get(key)
    if (!obj) {
      return new Response(JSON.stringify({ error: "File not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      })
    }

    // Artifact names are versioned (per-release DMG), so immutable caching is
    // safe and keeps downloads off the Worker on repeat requests.
    return new Response(obj.body, {
      headers: {
        "Content-Type": obj.httpMetadata?.contentType ?? "application/octet-stream",
        "Content-Length": String(obj.size),
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    })
  } catch (err) {
    return new Response(JSON.stringify({ error: "Download failed" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    })
  }
}
