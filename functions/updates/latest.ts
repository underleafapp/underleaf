const REPO = "electr1fy0/talex"
const GH_API = "https://api.github.com"

interface Release {
  tag_name: string
  assets: Array<{
    name: string
    browser_download_url: string
    content_type: string
  }>
}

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

export const onRequest: PagesFunction = async (context) => {
  const { request } = context

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204 })
  }

  const token = context.env.GH_TOKEN as string | undefined
  const headers: Record<string, string> = {
    Accept: "application/vnd.github.v3+json",
    "User-Agent": "underleaf-updater",
  }
  if (token) {
    headers.Authorization = `token ${token}`
  }

  try {
    const res = await fetch(`${GH_API}/repos/${REPO}/releases/latest`, { headers })
    if (!res.ok) {
      return new Response(JSON.stringify({ error: "No releases found" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      })
    }

    const release: Release = await res.json()
    const manifestAsset = release.assets.find((a) => a.name === "latest.json")

    if (!manifestAsset) {
      return new Response(JSON.stringify({
        error: "No update manifest found in latest release",
      }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      })
    }

    const manifestRes = await fetch(manifestAsset.browser_download_url)
    if (!manifestRes.ok) {
      return new Response(JSON.stringify({ error: "Failed to fetch manifest" }), {
        status: 502,
        headers: { "Content-Type": "application/json" },
      })
    }

    const manifest: UpdateManifest = await manifestRes.json()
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
