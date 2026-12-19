// A shared document's page: the app's shell with the document's title and link-preview tags (packages/accounts).
import { sharePage } from "../../packages/accounts/src/share-page"
import type { Env } from "../../packages/accounts/src/platform"

interface Context {
  request: Request
  env: Env & { ASSETS: { fetch(input: Request | string): Promise<Response> } }
  params: { id: string | string[] }
}

export const onRequestGet = async ({ request, env, params }: Context): Promise<Response> => {
  // Pages serves app.html as /app (pretty URLs); follow its redirect if it answers with one.
  let shell = await env.ASSETS.fetch(new URL("/app.html", request.url).toString())
  const moved = shell.headers.get("Location")
  if (shell.status >= 300 && shell.status < 400 && moved) shell = await env.ASSETS.fetch(new URL(moved, request.url).toString())
  if (!shell.ok) return shell
  return sharePage(request, env, await shell.text(), String(params.id))
}
