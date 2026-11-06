// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest"
import { app } from "../[[route]]"
import { createSqliteD1 } from "../../test-support/sqlite-d1"

const schema = [
  "schema.sql",
  "migrations/048_unified_agent_cloud.sql",
  "migrations/049_agent_template_history_guards.sql",
  "migrations/050_idempotent_docx_export_permits.sql",
  "migrations/051_cloud_lifecycle_claims.sql",
  "migrations/054_document_members.sql",
]

const open: Array<() => void> = []
afterEach(() => { for (const close of open.splice(0)) close() })

function makeBucket() {
  const objects = new Map<string, string>()
  return {
    async get(key: string) {
      const value = objects.get(key)
      return value === undefined ? null : { key, json: async () => JSON.parse(value), text: async () => value }
    },
    async put(key: string, value: string) { objects.set(key, value) },
    async delete(keyOrKeys: string | string[]) { for (const key of typeof keyOrKeys === "string" ? [keyOrKeys] : keyOrKeys) objects.delete(key) },
    async list() { return { objects: [], truncated: false } },
  } as unknown as R2Bucket
}

function document(id: string, title = "Plan", text = "Hello") {
  return {
    version: 2, schemaRevision: 2, id, title,
    content: [{ id: "p1", type: "p", children: [{ text }] }],
    publishing: {}, variables: [],
    createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z",
  }
}

function setup() {
  const database = createSqliteD1(schema)
  open.push(database.close)
  const env = { DB: database.db, DATA_BUCKET: makeBucket(), APP_ENV: "test", FRONTEND_URL: "https://underleaf.xyz" }
  const addUser = (id: string, email = `${id}@example.test`) => {
    database.sql.prepare("INSERT INTO users (id,email,name,plan,created_at,updated_at,whitelisted) VALUES (?, ?, ?, 'pro', 1, 1, 0)")
      .run(id, email, id[0]!.toUpperCase() + id.slice(1))
    database.sql.prepare("INSERT INTO sessions (id,user_id,created_at,expires_at) VALUES (?, ?, ?, ?)")
      .run(`session-${id}`, id, Date.now(), Date.now() + 86_400_000)
    return (path: string, init: RequestInit = {}) => app.request(path, {
      ...init,
      headers: { Cookie: `__session=session-${id}`, ...(init.body ? { "Content-Type": "application/json" } : {}), ...(init.headers ?? {}) },
    }, env)
  }
  return { database, env, addUser }
}

async function save(as: ReturnType<ReturnType<typeof setup>["addUser"]>, id: string, clientVersion: number | null, text: string) {
  return as(`/api/drafts/${id}`, {
    method: "PUT",
    body: JSON.stringify({ ...document(id, "Plan", text), mutationId: crypto.randomUUID(), ...(clientVersion === null ? {} : { clientVersion }) }),
  })
}

describe("sharing a document with teammates", () => {
  it("lets editors read and save, viewers only read, and strangers nothing", async () => {
    const { addUser } = setup()
    const ada = addUser("ada")
    const ben = addUser("ben")
    const cy = addUser("cy")
    const dee = addUser("dee")
    expect((await save(ada, "doc-1", null, "v1")).status).toBe(200)

    const invite = (email: string, role: string) => ada("/api/drafts/doc-1/members", { method: "POST", body: JSON.stringify({ email, role }) })
    expect((await invite("BEN@example.test", "editor")).status).toBe(201)
    const invited = await invite("cy@example.test", "viewer")
    const members = await invited.json() as { role: string; members: Array<{ email: string; role: string; pending: boolean }> }
    expect(members.role).toBe("owner")
    expect(members.members.map((member) => [member.email, member.role, member.pending])).toEqual([
      ["ada@example.test", "owner", false],
      ["ben@example.test", "editor", false],
      ["cy@example.test", "viewer", false],
    ])

    // Ben edits through the REST path; the save lands in Ada's document.
    const benRead = await ben("/api/drafts/doc-1")
    expect(benRead.status).toBe(200)
    expect(await benRead.json()).toMatchObject({ title: "Plan", _version: 1, _access: { role: "editor" } })
    expect((await save(ben, "doc-1", 1, "edited by Ben")).status).toBe(200)
    const adaRead = await (await ada("/api/drafts/doc-1")).json() as { _version: number; content: Array<{ children: Array<{ text: string }> }>; _access?: unknown }
    expect(adaRead._version).toBe(2)
    expect(adaRead.content[0]!.children[0]!.text).toBe("edited by Ben")
    expect(adaRead._access).toEqual({ role: "owner" })

    // Cy can read and see history, but not save.
    expect(await (await cy("/api/drafts/doc-1")).json()).toMatchObject({ _access: { role: "viewer" } })
    const cySave = await save(cy, "doc-1", 2, "nope")
    expect(cySave.status).toBe(403)
    expect(await cySave.json()).toMatchObject({ code: "READ_ONLY" })
    expect((await cy("/api/drafts/doc-1/snapshots")).status).toBe(200)

    // Dee was never invited.
    expect((await dee("/api/drafts/doc-1")).status).toBe(404)
    expect((await dee("/api/drafts/doc-1/members")).status).toBe(404)

    // Members can't share, delete or rename.
    expect((await ben("/api/drafts/doc-1/members", { method: "POST", body: JSON.stringify({ email: "dee@example.test", role: "editor" }) })).status).toBe(403)
    expect((await ben("/api/drafts/doc-1", { method: "DELETE" })).status).not.toBe(200)
    expect((await ada("/api/drafts/doc-1")).status).toBe(200)

    // Shared documents list.
    const shared = await (await ben("/api/drafts/shared")).json() as { documents: Array<{ id: string; role: string; owner: { email: string } }> }
    expect(shared.documents).toEqual([expect.objectContaining({ id: "doc-1", role: "editor", owner: expect.objectContaining({ email: "ada@example.test" }) })])
    expect((await (await dee("/api/drafts/shared")).json() as { documents: unknown[] }).documents).toEqual([])
  })

  it("holds an invite for someone without an account until they sign in", async () => {
    const { addUser } = setup()
    const ada = addUser("ada")
    await save(ada, "doc-1", null, "v1")
    const pending = await (await ada("/api/drafts/doc-1/members", { method: "POST", body: JSON.stringify({ email: "Eve@Example.test", role: "editor" }) })).json() as { members: Array<{ email: string; pending: boolean }> }
    expect(pending.members[1]).toMatchObject({ email: "eve@example.test", pending: true })

    const eve = addUser("eve", "eve@example.test")
    const shared = await (await eve("/api/drafts/shared")).json() as { documents: Array<{ id: string }> }
    expect(shared.documents.map((entry) => entry.id)).toEqual(["doc-1"])
    expect((await eve("/api/drafts/doc-1")).status).toBe(200)
    const after = await (await ada("/api/drafts/doc-1/members")).json() as { members: Array<{ email: string; pending: boolean; name: string | null }> }
    expect(after.members[1]).toMatchObject({ email: "eve@example.test", pending: false, name: "Eve" })
  })

  it("changes roles, removes people and lets members leave", async () => {
    const { addUser } = setup()
    const ada = addUser("ada")
    const ben = addUser("ben")
    await save(ada, "doc-1", null, "v1")
    await ada("/api/drafts/doc-1/members", { method: "POST", body: JSON.stringify({ email: "ben@example.test", role: "editor" }) })

    expect((await ada("/api/drafts/doc-1/members", { method: "PATCH", body: JSON.stringify({ email: "ben@example.test", role: "viewer" }) })).status).toBe(200)
    expect((await save(ben, "doc-1", 1, "blocked")).status).toBe(403)

    // Ben can't remove Ada's other settings, but can leave.
    expect((await ben("/api/drafts/doc-1/members?email=ada%40example.test", { method: "DELETE" })).status).toBe(404)
    expect(await (await ben("/api/drafts/doc-1/members?email=ben%40example.test", { method: "DELETE" })).json()).toEqual({ left: true })
    expect((await ben("/api/drafts/doc-1")).status).toBe(404)

    await ada("/api/drafts/doc-1/members", { method: "POST", body: JSON.stringify({ email: "ben@example.test", role: "editor" }) })
    expect((await ben("/api/drafts/doc-1")).status).toBe(200)
    expect((await ada("/api/drafts/doc-1/members?email=ben%40example.test", { method: "DELETE" })).status).toBe(200)
    expect((await ben("/api/drafts/doc-1")).status).toBe(404)
  })

  it("ends sharing when the owner trashes or deletes the document", async () => {
    const { addUser, database } = setup()
    const ada = addUser("ada")
    const ben = addUser("ben")
    await save(ada, "doc-1", null, "v1")
    await ada("/api/drafts/doc-1/members", { method: "POST", body: JSON.stringify({ email: "ben@example.test", role: "editor" }) })
    database.sql.prepare("UPDATE drafts SET trashed_at = ? WHERE id = ?").run(Date.now(), "doc-1")
    expect((await ben("/api/drafts/doc-1")).status).toBe(404)
    expect((await (await ben("/api/drafts/shared")).json() as { documents: unknown[] }).documents).toEqual([])

    expect((await ada("/api/drafts/doc-1", { method: "DELETE" })).status).toBe(200)
    expect(database.sql.prepare("SELECT COUNT(*) AS count FROM document_members").get()).toEqual({ count: 0 })
  })

  it("rejects bad invites", async () => {
    const { addUser } = setup()
    const ada = addUser("ada")
    await save(ada, "doc-1", null, "v1")
    const post = (body: unknown) => ada("/api/drafts/doc-1/members", { method: "POST", body: JSON.stringify(body) })
    expect((await post({ email: "not-an-email", role: "editor" })).status).toBe(400)
    expect((await post({ email: "ben@example.test", role: "owner" })).status).toBe(400)
    expect((await post({ email: "ada@example.test", role: "editor" })).status).toBe(400)
  })
})
