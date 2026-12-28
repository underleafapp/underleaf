// underleaf.xyz as one Worker: the built site is static assets (dist/), and this script answers only the API
// (sign-in, account, share links) and a shared document's page. Everything else is served from the assets
// without running it (run_worker_first in cloudflare.config.ts), which keeps the site within the free plan.
import { handleApi, type Env as ApiEnv } from "../packages/accounts/src/api"
import { sharePage } from "../packages/accounts/src/share-page"
import { cleanShareCopies } from "../packages/accounts/src/share-copies"

interface Env extends ApiEnv {
  ASSETS: { fetch(input: Request | string): Promise<Response> }
}

const SHARE_PATH = /^\/s\/([^/]+)\/?$/

export default {
  async scheduled(_event: unknown, env: Env): Promise<void> {
    await cleanShareCopies(env, 100)
  },

  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return handleApi(request, env)
    const share = SHARE_PATH.exec(url.pathname)
    if (share && (request.method === "GET" || request.method === "HEAD")) {
      // The app's shell (app.html, served as /app), with the document's title and link-preview tags.
      let shell = await env.ASSETS.fetch(new URL("/app.html", request.url).toString())
      const moved = shell.headers.get("Location")
      if (shell.status >= 300 && shell.status < 400 && moved) shell = await env.ASSETS.fetch(new URL(moved, request.url).toString())
      if (!shell.ok) return shell
      return sharePage(request, env, await shell.text(), share[1]!)
    }
    return env.ASSETS.fetch(request)
  },
}
