import type { Env } from "./platform"
import { escapeHtml } from "./http"
import { shareMeta } from "./shares"

/**
 * /s/<id>: the app's shell with the shared document's title in <title> and the link-preview tags, so a link pasted
 * into a chat shows what it is. The page itself loads the document from /api/shares/<id>.
 * Shared documents are written by anyone, so the page runs under a Content Security Policy that allows only this
 * site's own scripts (and the shell's inline ones, by hash): text in a document can never become a script.
 */
export async function sharePage(request: Request, env: Env, shell: string, id: string): Promise<Response> {
  const meta = await shareMeta(env, id).catch(() => null)
  const url = new URL(request.url)
  const title = meta ? meta.title : "Link not found"
  const description = meta ? (meta.ownerName ? `Shared by ${meta.ownerName} with Underleaf` : "Shared with Underleaf") : "This link was turned off or never existed."
  const imageUrl = `${url.origin}/opengraph-image.png`
  const tags = [
    `<title>${escapeHtml(title)} · Underleaf</title>`,
    `<meta name="description" content="${escapeHtml(description)}">`,
    `<meta name="robots" content="noindex">`,
    `<meta property="og:type" content="article">`,
    `<meta property="og:site_name" content="Underleaf">`,
    `<meta property="og:locale" content="en_US">`,
    `<meta property="og:title" content="${escapeHtml(title)}">`,
    `<meta property="og:description" content="${escapeHtml(description)}">`,
    `<meta property="og:url" content="${escapeHtml(url.origin + url.pathname)}">`,
    ...(meta
      ? [
          `<meta property="og:image" content="${escapeHtml(imageUrl)}">`,
          `<meta property="og:image:type" content="image/png">`,
          `<meta property="og:image:width" content="1200">`,
          `<meta property="og:image:height" content="630">`,
          `<meta property="og:image:alt" content="Underleaf — Document tool for every agent">`,
          `<meta name="twitter:card" content="summary_large_image">`,
          `<meta name="twitter:site" content="@underleafapp">`,
          `<meta name="twitter:title" content="${escapeHtml(title)}">`,
          `<meta name="twitter:description" content="${escapeHtml(description)}">`,
          `<meta name="twitter:image" content="${escapeHtml(imageUrl)}">`,
          `<meta name="twitter:image:alt" content="Underleaf — Document tool for every agent">`,
        ]
      : [`<meta name="twitter:card" content="summary">`]),
  ].join("\n    ")
  const html = shell
    .replace(/<title>[\s\S]*?<\/title>/i, "")
    .replace(/<meta\s+(?:name|property)="(?:description|robots|og:[^"]*|twitter:[^"]*)"[^>]*>\s*/gi, "")
    .replace(/<link\s+rel="canonical"[^>]*>\s*/gi, "")
    // A function, so "$1" or "$&" in a title is text and not a replacement pattern.
    .replace(/<head[^>]*>/i, (head) => `${head}\n    ${tags}`)
  return new Response(html, {
    status: meta ? 200 : 404,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-cache",
      "X-Robots-Tag": "noindex",
      "Content-Security-Policy": await sharePagePolicy(html),
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  })
}

/** Scripts from this site and the shell's own inline ones; no plugins, no framing, forms post nowhere else. */
export async function sharePagePolicy(html: string): Promise<string> {
  const hashes: string[] = []
  for (const match of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) {
    const body = match[1] ?? ""
    if (!body.trim()) continue
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body))
    hashes.push(`'sha256-${btoa(String.fromCharCode(...new Uint8Array(digest)))}'`)
  }
  return [
    `script-src 'self' 'wasm-unsafe-eval' ${hashes.join(" ")}`.trim(),
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ")
}
