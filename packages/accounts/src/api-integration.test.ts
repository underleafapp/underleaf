import { readFileSync } from "node:fs"
import path from "node:path"
import { beforeEach, describe, expect, it } from "vitest"

import { handleApi, type Env, type Network } from "./api"
import type { D1Database, D1PreparedStatement, D1Result, KVNamespace } from "./platform"
import { cleanShareCopies } from "./share-copies"
import { sharePage } from "./share-page"
import { MAX_SHARE_BYTES } from "./limits"

// node:sqlite is in Node 22.5 and later; the API's SQL runs on it as on D1 (also SQLite).
const sqlite = await import("node:sqlite").catch(() => null)

function d1(): D1Database {
  const db = new sqlite!.DatabaseSync(":memory:")
  db.exec(readFileSync(path.resolve(import.meta.dirname, "../../../migrations/0022_accounts_and_shares.sql"), "utf8"))
  db.exec(readFileSync(path.resolve(import.meta.dirname, "../../../migrations/0023_share_copies.sql"), "utf8"))
  const statement = (query: string, values: unknown[] = []): D1PreparedStatement => ({
    bind: (...next) => statement(query, next),
    first: async <T,>() => (db.prepare(query).get(...(values as never[])) ?? null) as T | null,
    all: async <T,>() => ({ results: db.prepare(query).all(...(values as never[])) as T[], meta: {} }),
    run: async () => {
      // RETURNING statements return rows; plain ones report changes.
      const result = db.prepare(query).run(...(values as never[]))
      return { results: [], meta: { changes: Number(result.changes) } } as D1Result
    },
  })
  return {
    prepare: (query) => statement(query),
    batch: async (statements) => Promise.all(statements.map((each) => each.run())),
  }
}

function kv(): KVNamespace & { objects: Map<string, string> } {
  const objects = new Map<string, string>()
  return {
    objects,
    get: async (key) => objects.get(key) ?? null,
    put: async (key, value) => { objects.set(key, value) },
    delete: async (key) => { objects.delete(key) },
  }
}

const google: Network = {
  fetch: async (input) => {
    if (input.startsWith("https://oauth2.googleapis.com/token")) return new Response(JSON.stringify({ access_token: "google-access" }))
    if (input.startsWith("https://www.googleapis.com/oauth2/v2/userinfo")) {
      return new Response(JSON.stringify({ id: "g-123", email: "ada@example.com", name: "Ada", picture: "https://example.com/a.png", verified_email: true }))
    }
    return new Response("unexpected", { status: 500 })
  },
}

const ORIGIN = "https://underleaf.xyz"
const doc = (title: string, text = "Hello") => ({ version: 2, schemaRevision: 2, id: crypto.randomUUID(), title, content: [{ id: "a", type: "p", children: [{ text }] }], variables: {}, publishing: {}, createdAt: "2026-12-18T00:00:00.000Z", updatedAt: "2026-12-18T00:00:00.000Z" })

describe.skipIf(!sqlite)("accounts and share links API", () => {
  let env: Env & { SHARE_COPIES: ReturnType<typeof kv> }
  const call = (pathname: string, init: RequestInit = {}) => handleApi(new Request(ORIGIN + pathname, init), env, google)

  beforeEach(() => {
    env = { DB: d1(), SHARE_COPIES: kv(), GOOGLE_CLIENT_ID: "client", GOOGLE_CLIENT_SECRET: "secret", GOOGLE_REDIRECT_URI: `${ORIGIN}/api/auth/callback` }
  })

  async function signInBrowser(): Promise<string> {
    const start = await call("/api/auth/google?return=/s/abc")
    const state = new URL(start.headers.get("Location")!).searchParams.get("state")!
    const back = await call(`/api/auth/callback?code=c&state=${state}`)
    expect(back.status).toBe(302)
    expect(back.headers.get("Location")).toBe("/s/abc")
    const cookie = back.headers.get("Set-Cookie")!
    expect(cookie).toMatch(/__session=\w+; Path=\/; HttpOnly; SameSite=Lax; Max-Age=\d+; Secure/)
    return cookie.split(";")[0]!
  }

  async function signInApp(network = google): Promise<string> {
    const start = await call("/api/auth/google?app_port=53111&app_state=abcdefghijklmnop")
    const state = new URL(start.headers.get("Location")!).searchParams.get("state")!
    const back = await handleApi(new Request(`${ORIGIN}/api/auth/callback?code=c&state=${state}`), env, network)
    const target = new URL(back.headers.get("Location")!)
    expect(target.origin).toBe("http://127.0.0.1:53111")
    expect(target.pathname).toBe("/callback")
    expect(target.searchParams.get("state")).toBe("abcdefghijklmnop")
    return target.searchParams.get("token")!
  }

  it("signs a browser in with Google and says who it is", async () => {
    const cookie = await signInBrowser()
    const me = await call("/api/auth/me", { headers: { Cookie: cookie } })
    expect(await me.json()).toEqual({ user: expect.objectContaining({ email: "ada@example.com", name: "Ada" }) })
    expect((await call("/api/auth/me")).status).toBe(401)
  })

  it("refuses a replayed or unknown sign-in state, and return paths to other sites", async () => {
    const start = await call("/api/auth/google?return=//evil.example/x")
    const state = new URL(start.headers.get("Location")!).searchParams.get("state")!
    const first = await call(`/api/auth/callback?code=c&state=${state}`)
    expect(first.headers.get("Location")).toBe("/")
    const again = await call(`/api/auth/callback?code=c&state=${state}`)
    expect(again.headers.get("Location")).toBe("/?auth_error=expired")
    expect(again.headers.get("Set-Cookie")).toBeNull()
    expect((await call("/api/auth/google?app_port=80&app_state=abcdefghijklmnop")).status).toBe(400)
    expect((await call("/api/auth/google?app_port=5000&app_state=short")).status).toBe(400)
  })

  it("gives the app a token on its loopback address, which works until signed out", async () => {
    const token = await signInApp()
    expect(token).toMatch(/^ul_[A-Za-z0-9]{40}$/)
    const auth = { Authorization: `Bearer ${token}` }
    expect((await call("/api/auth/me", { headers: auth })).status).toBe(200)
    expect((await call("/api/auth/signout", { method: "POST", headers: auth })).status).toBe(200)
    expect((await call("/api/auth/me", { headers: auth })).status).toBe(401)
  })

  it("keeps a dollar in a shared title, and leaves no copy of a link turned off while it was being updated", async () => {
    const token = await signInApp()
    const auth = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }
    const created = await call("/api/shares", { method: "POST", headers: auth, body: JSON.stringify({ document: doc("Raising $1M for $& and $' ") }) })
    const { share } = await created.json() as { share: { id: string } }
    const page = await sharePage(new Request(`${ORIGIN}/s/${share.id}`), env, '<html><head lang="en"></head><body></body></html>', share.id)
    expect(await page.text()).toContain("<title>Raising $1M for $&amp; and $&#39; · Underleaf</title>")
    const put = env.SHARE_COPIES.put
    env.SHARE_COPIES.put = async (key, value) => {
      await call(`/api/shares/${share.id}`, { method: "DELETE", headers: auth })
      await put(key, value)
    }
    expect((await call(`/api/shares/${share.id}`, { method: "PUT", headers: auth, body: JSON.stringify({ document: doc("Later") }) })).status).toBe(404)
    expect(env.SHARE_COPIES.objects.size).toBe(0)
    expect((await call("/api/shares/%E0%A4%A")).status).toBe(404)
  })

  it("publishes, reads without sign-in, republishes behind the same link, and turns it off", async () => {
    const token = await signInApp()
    const auth = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }
    const created = await call("/api/shares", { method: "POST", headers: auth, body: JSON.stringify({ document: doc("Plan") }) })
    expect(created.status).toBe(201)
    const { share } = await created.json() as { share: { id: string; url: string; title: string } }
    expect(share.url).toBe(`${ORIGIN}/s/${share.id}`)
    expect(share.title).toBe("Plan")
    const [key] = env.SHARE_COPIES.objects.keys()
    expect(key).toBeTruthy()

    const read = await call(`/api/shares/${share.id}`)
    expect(read.headers.get("X-Robots-Tag")).toBe("noindex")
    const body = await read.json() as { share: { title: string; ownerName: string; isOwner: boolean; document: { content: Array<{ children: Array<{ text: string }> }> } } }
    expect(body.share).toMatchObject({ title: "Plan", ownerName: "Ada", isOwner: false })
    expect(body.share.document.content[0]!.children[0]!.text).toBe("Hello")
    expect(await (await call(`/api/shares/${share.id}`, { headers: auth })).json()).toMatchObject({ share: { isOwner: true } })

    const updated = await call(`/api/shares/${share.id}`, { method: "PUT", headers: auth, body: JSON.stringify({ document: doc("Plan v2", "Changed") }) })
    expect(updated.status).toBe(200)
    expect(env.SHARE_COPIES.objects.size).toBe(1)
    expect(env.SHARE_COPIES.objects.has(key!)).toBe(false)
    const reread = await (await call(`/api/shares/${share.id}`)).json() as typeof body
    expect(reread.share.title).toBe("Plan v2")
    expect(reread.share.document.content[0]!.children[0]!.text).toBe("Changed")

    const list = await (await call("/api/shares", { headers: auth })).json() as { shares: unknown[] }
    expect(list.shares).toHaveLength(1)

    expect((await call(`/api/shares/${share.id}`, { method: "DELETE", headers: auth })).status).toBe(200)
    expect((await call(`/api/shares/${share.id}`)).status).toBe(404)
    expect(env.SHARE_COPIES.objects.size).toBe(0)
  })

  it("allows ten active shares per account, updates at capacity and reuse after revocation", async () => {
    const headers = { Authorization: `Bearer ${await signInApp()}`, "Content-Type": "application/json" }
    const create = (title: string) => call("/api/shares", { method: "POST", headers, body: JSON.stringify({ document: doc(title) }) })
    for (let i = 1; i <= 10; i++) expect((await create(`Plan ${i}`)).status).toBe(201)
    const denied = await create("Eleventh")
    expect(denied.status).toBe(409)
    expect(await denied.json()).toMatchObject({ error: { code: "too_many", message: expect.stringContaining("10 documents") } })
    expect(env.SHARE_COPIES.objects.size).toBe(10)

    const other = await signInApp({ fetch: async (input, init) => input.includes("userinfo")
      ? new Response(JSON.stringify({ id: "g-other", email: "other@example.com" })) : google.fetch(input, init) })
    expect((await call("/api/shares", { method: "POST", headers: { ...headers, Authorization: `Bearer ${other}` }, body: JSON.stringify({ document: doc("Other") }) })).status).toBe(201)
    const { shares } = await (await call("/api/shares", { headers })).json() as { shares: { id: string }[] }
    expect(shares).toHaveLength(10)
    const url = `/api/shares/${shares[0]!.id}`
    expect((await call(url, { method: "PUT", headers, body: JSON.stringify({ document: doc("Updated") }) })).status).toBe(200)
    expect((await call(url, { method: "DELETE", headers })).status).toBe(200)
    expect((await create("Replacement")).status).toBe(201)
    expect((await create("One too many")).status).toBe(409)
  })

  it("prevents two uploads from claiming the tenth slot and cleans up the losing copy", async () => {
    const headers = { Authorization: `Bearer ${await signInApp()}`, "Content-Type": "application/json" }
    const create = (title: string) => call("/api/shares", { method: "POST", headers, body: JSON.stringify({ document: doc(title) }) })
    for (let i = 1; i <= 9; i++) expect((await create(`Plan ${i}`)).status).toBe(201)
    const put = env.SHARE_COPIES.put
    env.SHARE_COPIES.put = async (key, value) => {
      env.SHARE_COPIES.put = put
      expect((await create("First to finish")).status).toBe(201)
      await put(key, value)
    }
    const denied = await create("Last to finish")
    expect(denied.status).toBe(409)
    expect(await denied.json()).toMatchObject({ error: { code: "too_many" } })
    expect(env.SHARE_COPIES.objects.size).toBe(10)
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM published_shares").first()).toEqual({ n: 10 })
  })

  it("ignores links without a KV revision, including in previews and owner lists", async () => {
    const headers = { Authorization: `Bearer ${await signInApp()}`, "Content-Type": "application/json" }
    const id = "abcdefghijklmnop"
    await env.DB.prepare("INSERT INTO shares (id, owner_id, title, bytes, created_at, updated_at) SELECT ?, id, 'Old', 20, 1, 1 FROM users").bind(id).run()
    expect((await call(`/api/shares/${id}`)).status).toBe(404)
    expect((await sharePage(new Request(`${ORIGIN}/s/${id}`), env, "<head></head>", id)).status).toBe(404)
    expect(await (await call("/api/shares", { headers })).json()).toEqual({ shares: [] })
    expect((await call(`/api/shares/${id}`, { method: "PUT", headers, body: JSON.stringify({ document: doc("New") }) })).status).toBe(404)
    expect(env.SHARE_COPIES.objects.size).toBe(0)
  })

  it("keeps the last copy when KV refuses a write and retries cleanup of interrupted uploads", async () => {
    const headers = { Authorization: `Bearer ${await signInApp()}`, "Content-Type": "application/json" }
    const body = JSON.stringify({ document: doc("Original") })
    const { share } = await (await call("/api/shares", { method: "POST", headers, body })).json() as { share: { id: string } }
    const url = `/api/shares/${share.id}`
    const put = env.SHARE_COPIES.put
    env.SHARE_COPIES.put = async (key, value) => {
      await put(key, value)
      throw new Error("write interrupted")
    }
    expect((await call(url, { method: "PUT", headers, body: JSON.stringify({ document: doc("Later") }) })).status).toBe(503)
    await env.DB.prepare("UPDATE share_cleanup SET delete_after = unixepoch() - 1").run()
    await cleanShareCopies(env)
    expect(env.SHARE_COPIES.objects.size).toBe(1)
    expect(await (await call(url)).json()).toMatchObject({ share: { title: "Original" } })
    env.SHARE_COPIES.get = async () => null
    expect((await call(url)).status).toBe(503)
  })

  it("revokes immediately when KV deletes fail and retries only the retired copies", async () => {
    const headers = { Authorization: `Bearer ${await signInApp()}`, "Content-Type": "application/json" }
    const body = JSON.stringify({ document: doc("Plan") })
    const { share } = await (await call("/api/shares", { method: "POST", headers, body })).json() as { share: { id: string } }
    const url = `/api/shares/${share.id}`
    const remove = env.SHARE_COPIES.delete
    env.SHARE_COPIES.delete = async () => { throw new Error("daily quota") }
    expect((await call(url, { method: "PUT", headers, body: JSON.stringify({ document: doc("New") }) })).status).toBe(200)
    expect(env.SHARE_COPIES.objects.size).toBe(2)
    expect(await (await call(url)).json()).toMatchObject({ share: { document: { title: "New" } } })
    expect((await call(url, { method: "DELETE", headers })).status).toBe(200)
    expect((await call(url)).status).toBe(404)
    env.SHARE_COPIES.delete = remove
    await cleanShareCopies(env)
    expect(env.SHARE_COPIES.objects.size).toBe(0)
  })

  it("keeps other people's links out of reach", async () => {
    const owner = await signInApp()
    const { share } = await (await call("/api/shares", { method: "POST", headers: { Authorization: `Bearer ${owner}`, "Content-Type": "application/json" }, body: JSON.stringify({ document: doc("Mine") }) })).json() as { share: { id: string } }
    // A second person.
    const other: Network = { fetch: async (input, init) => input.includes("userinfo") ? new Response(JSON.stringify({ id: "g-999", email: "bob@example.com", name: "Bob" })) : google.fetch(input, init) }
    const bob = await signInApp(other)
    const headers = { Authorization: `Bearer ${bob}`, "Content-Type": "application/json" }
    expect((await call(`/api/shares/${share.id}`, { method: "PUT", headers, body: JSON.stringify({ document: doc("Hijack") }) })).status).toBe(404)
    expect((await call(`/api/shares/${share.id}`, { method: "DELETE", headers })).status).toBe(404)
    expect((await call(`/api/shares/${share.id}`)).status).toBe(200)
  })

  it("refuses cookie writes from another site, bad documents and oversized ones", async () => {
    const cookie = await signInBrowser()
    const body = JSON.stringify({ document: doc("X") })
    expect((await call("/api/shares", { method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json", Origin: "https://evil.example" }, body })).status).toBe(403)
    expect((await call("/api/shares", { method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json" }, body })).status).toBe(403)
    const ok = await call("/api/shares", { method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json", Origin: ORIGIN }, body })
    expect(ok.status).toBe(201)
    const write = (payload: string) => call("/api/shares", { method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json", Origin: ORIGIN }, body: payload })
    expect((await write(JSON.stringify({ document: { version: 1, content: [] } }))).status).toBe(400)
    expect((await write("not json")).status).toBe(400)
    expect((await write(JSON.stringify({ document: doc("Big", "x".repeat(MAX_SHARE_BYTES)) }))).status).toBe(413)
    expect((await call("/api/shares/../../etc")).status).toBe(404)
    expect((await call("/api/shares/short")).status).toBe(404)
  })

  it("deletes an account with its links", async () => {
    const token = await signInApp()
    const auth = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }
    const { share } = await (await call("/api/shares", { method: "POST", headers: auth, body: JSON.stringify({ document: doc("Gone") }) })).json() as { share: { id: string } }
    expect((await call("/api/account", { method: "DELETE", headers: auth })).status).toBe(200)
    expect(env.SHARE_COPIES.objects.size).toBe(0)
    expect((await call(`/api/shares/${share.id}`)).status).toBe(404)
    expect((await call("/api/auth/me", { headers: auth })).status).toBe(401)
  })

  it("serves the share page with the title escaped, preview tags and a script policy", async () => {
    const token = await signInApp()
    const { share } = await (await call("/api/shares", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ document: doc('Q3 <script>alert(1)</script> "plan"') }) })).json() as { share: { id: string } }
    const shell = '<!doctype html><html><head><meta charset="utf-8"><title>Underleaf</title><meta name="description" content="x"><script>document.documentElement.classList.add("has-js")</script></head><body><div id="root"></div><script type="module" src="/assets/main.js"></script></body></html>'
    const page = await sharePage(new Request(`${ORIGIN}/s/${share.id}`), env, shell, share.id)
    const html = await page.text()
    expect(page.status).toBe(200)
    expect(html).toContain("<title>Q3 &lt;script&gt;alert(1)&lt;/script&gt; &quot;plan&quot; · Underleaf</title>")
    expect(html).not.toContain("<script>alert(1)")
    expect(html).toContain('<meta property="og:description" content="Shared by Ada with Underleaf">')
    expect(html).toContain(`<meta property="og:image" content="${ORIGIN}/opengraph-image.png">`)
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image">')
    expect(html.match(/<title>/g)).toHaveLength(1)
    const policy = page.headers.get("Content-Security-Policy")!
    expect(policy).toMatch(/^script-src 'self' 'wasm-unsafe-eval' 'sha256-[A-Za-z0-9+/=]+'/)
    const missing = await sharePage(new Request(`${ORIGIN}/s/AAAAAAAAAAAAAAAA`), env, shell, "AAAAAAAAAAAAAAAA")
    expect(missing.status).toBe(404)
    expect(await missing.text()).toContain('<meta name="twitter:card" content="summary">')
  })
})
