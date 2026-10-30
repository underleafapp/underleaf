// @vitest-environment node
import { readFileSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import { hashSecret } from "../auth/agent-service"
import { digest, documentRevision } from "@underleaf/document-core/digest"
import { templateRevision } from "@underleaf/document-core/templates"
import { app } from "../[[route]]"
import { AuthService } from "../../../packages/runtime-node/src/auth/service"
import { ProfileStore } from "../../../packages/runtime-node/src/auth/profiles"
import type { CredentialStore, StoredCredential } from "../../../packages/runtime-node/src/auth/credentials"
import { CloudLifecycle } from "../../../packages/runtime-node/src/cloud/lifecycle"
import { CloudDocuments } from "../../../packages/runtime-node/src/cloud/documents"

type SqlValue = string | number | bigint | ArrayBuffer | ArrayBufferView | null
type BoundStatement = {
  query: string
  values: SqlValue[]
  bind(...values: SqlValue[]): BoundStatement
  first<T = unknown>(columnName?: string): Promise<T | null>
  all<T = unknown>(): Promise<{ results: T[] }>
  run(): Promise<{ meta: { changes: number } }>
}

const opened: DatabaseSync[] = []
afterEach(() => {
  for (const database of opened.splice(0)) database.close()
  vi.restoreAllMocks()
})

function createD1(): { sqlite: DatabaseSync; db: D1Database } {
  const sqlite = new DatabaseSync(":memory:")
  opened.push(sqlite)
  sqlite.exec(readFileSync("schema.sql", "utf8"))
  sqlite.exec(readFileSync("migrations/048_unified_agent_cloud.sql", "utf8"))
  sqlite.exec(readFileSync("migrations/049_agent_template_history_guards.sql", "utf8"))
  sqlite.exec(readFileSync("migrations/050_idempotent_docx_export_permits.sql", "utf8"))
  sqlite.exec(readFileSync("migrations/051_cloud_lifecycle_claims.sql", "utf8"))

  const prepare = (query: string): BoundStatement => {
    const statement: BoundStatement = {
      query,
      values: [],
      bind(...values) { this.values = values; return this },
      async first<T>(columnName?: string): Promise<T | null> {
        const row = sqlite.prepare(this.query).get(...this.values as never[]) as Record<string, unknown> | undefined
        if (!row) return null
        return (columnName ? row[columnName] ?? null : row) as T
      },
      async all<T>(): Promise<{ results: T[] }> {
        return { results: sqlite.prepare(this.query).all(...this.values as never[]) as T[] }
      },
      async run(): Promise<{ meta: { changes: number } }> {
        const result = sqlite.prepare(this.query).run(...this.values as never[])
        return { meta: { changes: Number(result.changes) } }
      },
    }
    return statement
  }

  const db = {
    prepare,
    async batch(statements: BoundStatement[]) {
      sqlite.exec("BEGIN IMMEDIATE")
      try {
        const results = statements.map((statement) => {
          const prepared = sqlite.prepare(statement.query)
          const rows = /\bRETURNING\b/i.test(statement.query)
            ? prepared.all(...statement.values as never[])
            : (prepared.run(...statement.values as never[]), [])
          const changes = Number((sqlite.prepare("SELECT changes() AS count").get() as { count: number }).count)
          return { results: rows, meta: { changes } }
        })
        sqlite.exec("COMMIT")
        return results
      } catch (error) {
        sqlite.exec("ROLLBACK")
        throw error
      }
    },
  } as unknown as D1Database
  return { sqlite, db }
}

function makeBucket() {
  const objects = new Map<string, string>()
  const bucket = {
    async get(key: string) {
      const value = objects.get(key)
      return value === undefined ? null : { key, json: async () => JSON.parse(value), text: async () => value }
    },
    async put(key: string, value: string) { objects.set(key, value) },
    async delete(keyOrKeys: string | string[]) {
      for (const key of typeof keyOrKeys === "string" ? [keyOrKeys] : keyOrKeys) objects.delete(key)
    },
    async list(options?: { prefix?: string; cursor?: string; limit?: number }) {
      const matching = [...objects.keys()].filter((key) => !options?.prefix || key.startsWith(options.prefix))
      return { objects: matching.map((key) => ({ key, uploaded: new Date(0) })), truncated: false }
    },
  }
  return { bucket: bucket as unknown as R2Bucket, objects }
}

function makeDocument(id = "doc-1", title = "Initial title") {
  return {
    version: 2 as const,
    schemaRevision: 2 as const,
    id,
    title,
    content: [{ id: "paragraph-1", type: "p", children: [{ text: "Hello" }] }],
    publishing: {},
    variables: [],
    createdAt: "2026-10-10T00:00:00.000Z",
    updatedAt: "2026-10-10T00:00:00.000Z",
  }
}

function addUser(sqlite: DatabaseSync, id = "user-1"): string {
  sqlite.prepare(`INSERT INTO users (id,email,name,plan,created_at,updated_at,whitelisted)
    VALUES (?, ?, ?, 'free', 1, 1, 0)`).run(id, `${id}@example.test`, "Test User")
  const sessionId = `session-${id}`
  sqlite.prepare("INSERT INTO sessions (id,user_id,created_at,expires_at) VALUES (?, ?, ?, ?)")
    .run(sessionId, id, Date.now(), Date.now() + 86_400_000)
  return sessionId
}

function makeEnv(db: D1Database, bucket: R2Bucket) {
  const values = new Map<string, string>()
  const sessions = {
    async get(key: string, type?: "text" | "json") {
      const value = values.get(key)
      if (value === undefined) return null
      return type === "json" ? JSON.parse(value) : value
    },
    async put(key: string, value: string) { values.set(key, value) },
    async delete(key: string) { values.delete(key) },
    async list() { return { keys: [], list_complete: true, cursor: "" } },
  }
  return {
    DB: db,
    DATA_BUCKET: bucket,
    AGENT_SESSIONS: sessions as unknown as KVNamespace,
    AGENT_TOKEN_PEPPER: "integration-test-pepper-at-least-32-characters-long",
    FRONTEND_URL: "https://underleaf.xyz",
    APP_ENV: "test",
  }
}

async function addAgentGrant(sqlite: DatabaseSync, userId: string, scopes: string[], suffix: string): Promise<string> {
  const grantId = `grant-${suffix}`
  const token = `uat_${crypto.randomUUID().replace(/-/g, "a")}${crypto.randomUUID().replace(/-/g, "b")}`
  const tokenHash = await hashSecret(token)
  sqlite.prepare(`INSERT INTO agent_grants (id,user_id,name,scopes_json,created_at) VALUES (?,?,?,?,?)`)
    .run(grantId, userId, "Integration", JSON.stringify(scopes), Date.now())
  sqlite.prepare(`INSERT INTO agent_access_tokens (token_hash,grant_id,user_id,created_at,expires_at)
    VALUES (?,?,?,?,?)`).run(tokenHash, grantId, userId, Date.now(), Date.now() + 86_400_000)
  return token
}

function cookieHeaders(sessionId: string): HeadersInit {
  return { Cookie: `__session=${sessionId}` }
}

async function requestJson<T>(response: Response): Promise<T> {
  return await response.json() as T
}

describe("unified cloud API against real SQLite transactions", () => {
  it("limits account reads to the grant owner and leaves browser/payment routes cookie-only", async () => {
    const { sqlite, db } = createD1()
    const sessionId = addUser(sqlite, "account-owner")
    addUser(sqlite, "other-account")
    const { bucket } = makeBucket()
    const env = makeEnv(db, bucket)
    const accountToken = await addAgentGrant(sqlite, "account-owner", ["account:read"], "account-read")
    const documentToken = await addAgentGrant(sqlite, "account-owner", ["documents:read"], "account-documents-only")
    const today = new Date().toISOString().slice(0, 10)
    sqlite.prepare("INSERT INTO token_budget (date,tier,used_tokens,updated_at) VALUES (?,?,?,?)")
      .run(today, "user:account-owner", 37, Date.now())
    sqlite.prepare("INSERT INTO token_budget (date,tier,used_tokens,updated_at) VALUES (?,?,?,?)")
      .run(today, "user:other-account", 9_999, Date.now())

    const headers = { Authorization: `Bearer ${accountToken}` }
    const account = await app.request("/api/auth/me", { headers }, env)
    expect(account.status).toBe(200)
    const accountBody = await requestJson<{ user: Record<string, unknown> }>(account)
    expect(accountBody.user).toMatchObject({ id: "account-owner", email: "account-owner@example.test", plan: "free" })
    expect(accountBody.user).not.toHaveProperty("customer_id")
    expect(accountBody.user).not.toHaveProperty("subscription_id")

    const history = await app.request("/api/usage/history", { headers }, env)
    expect(history.status).toBe(200)
    const historyBody = await requestJson<{ history: Array<{ date: string; user: number }> }>(history)
    expect(historyBody.history).toContainEqual({ date: today, total: 0, free: 0, user: 37 })
    expect(JSON.stringify(historyBody)).not.toContain("9999")

    for (const path of ["/api/auth/me", "/api/usage/history"]) {
      const denied = await app.request(path, { headers: { Authorization: `Bearer ${documentToken}` } }, env)
      expect(denied.status).toBe(403)
      expect(await denied.json()).toMatchObject({ code: "AGENT_SCOPE_DENIED" })
    }
    const accountCannotListGrants = await app.request("/api/auth/agent-grants", { headers }, env)
    expect(accountCannotListGrants.status).toBe(403)
    const accountCannotDeleteUser = await app.request("/api/auth/delete-account", { method: "POST", headers }, env)
    expect(accountCannotDeleteUser.status).toBe(403)
    const accountCannotReadPaymentDetails = await app.request("/api/payments/subscription", { headers }, env)
    expect(accountCannotReadPaymentDetails.status).toBe(403)

    const cookieAuth = await app.request("/api/auth/me", { headers: cookieHeaders(sessionId) }, env)
    expect(cookieAuth.status).toBe(200)
    expect(await cookieAuth.json()).toMatchObject({ user: { id: "account-owner" } })
  })

  it("authorizes a device, rotates refresh credentials idempotently, enforces scopes, and revokes access", async () => {
    const { sqlite, db } = createD1()
    const sessionId = addUser(sqlite)
    const { bucket } = makeBucket()
    const env = makeEnv(db, bucket)
    const unrelatedToken = await addAgentGrant(sqlite, "user-1", ["templates:read"], "unrelated")

    const start = await app.request("/api/auth/device-authorizations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientName: "Underleaf CLI test", scopes: ["documents:read"] }),
    }, env)
    expect(start.status).toBe(200)
    const authorization = await requestJson<{ deviceCode: string; userCode: string; verificationUriComplete: string }>(start)
    expect(authorization.verificationUriComplete).toContain(`/auth/device?code=${authorization.userCode}`)

    const pending = await app.request("/api/auth/device-token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ grantType: "device_code", deviceCode: authorization.deviceCode }),
    }, env)
    expect(pending.status).toBe(400)
    expect(await pending.json()).toMatchObject({ code: "AUTHORIZATION_PENDING" })

    const details = await app.request(`/api/auth/device-authorizations/${authorization.userCode}`, {
      headers: cookieHeaders(sessionId),
    }, env)
    expect(await details.json()).toMatchObject({ authorization: { status: "pending", scopes: ["documents:read"] } })

    const bearerDetails = await app.request(`/api/auth/device-authorizations/${authorization.userCode}`, {
      headers: { Authorization: `Bearer ${unrelatedToken}` },
    }, env)
    expect(bearerDetails.status).toBe(403)
    const bearerApproval = await app.request(`/api/auth/device-authorizations/${authorization.userCode}/decision`, {
      method: "POST",
      headers: { Authorization: `Bearer ${unrelatedToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ approved: true }),
    }, env)
    expect(bearerApproval.status).toBe(403)
    const crossSiteApproval = await app.request(`/api/auth/device-authorizations/${authorization.userCode}/decision`, {
      method: "POST",
      headers: {
        ...cookieHeaders(sessionId), Origin: "https://attacker.example", "Sec-Fetch-Site": "cross-site",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ approved: true }),
    }, env)
    expect(crossSiteApproval.status).toBe(403)

    const approved = await app.request(`/api/auth/device-authorizations/${authorization.userCode}/decision`, {
      method: "POST",
      headers: {
        ...cookieHeaders(sessionId),
        Origin: "https://underleaf.xyz",
        "Sec-Fetch-Site": "same-origin",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ approved: true }),
    }, env)
    expect(approved.status).toBe(200)

    const tokenResponse = await app.request("/api/auth/device-token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ grantType: "device_code", deviceCode: authorization.deviceCode }),
    }, env)
    expect(tokenResponse.status).toBe(200)
    const credential = await requestJson<{ accessToken: string; refreshToken: string; grant: { id: string } }>(tokenResponse)
    expect(credential.accessToken).toMatch(/^uat_/)
    const deviceIssuedAt = Date.now()
    const deviceReplayTime = vi.spyOn(Date, "now").mockReturnValue(deviceIssuedAt + 2_000)
    const deviceReplay = await app.request("/api/auth/device-token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ grantType: "device_code", deviceCode: authorization.deviceCode }),
    }, env)
    expect(await deviceReplay.json()).toEqual(credential)
    deviceReplayTime.mockRestore()

    const bearerGrantList = await app.request("/api/auth/agent-grants", {
      headers: { Authorization: `Bearer ${credential.accessToken}` },
    }, env)
    expect(bearerGrantList.status).toBe(403)
    const docxPermit = await app.request("/api/exports/check-docx", {
      method: "POST",
      headers: { Authorization: `Bearer ${credential.accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ operationId: "docx-export-operation-001", requestHash: "a".repeat(64) }),
    }, env)
    expect(docxPermit.status).toBe(200)
    expect(await docxPermit.json()).toEqual({ allowed: true, remaining: 49 })
    expect(sqlite.prepare("SELECT count FROM docx_exports WHERE user_id = 'user-1'").get())
      .toMatchObject({ count: 1 })
    const missingDocxFingerprint = await app.request("/api/exports/check-docx", {
      method: "POST",
      headers: { Authorization: `Bearer ${credential.accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ operationId: "docx-export-operation-002" }),
    }, env)
    expect(missingDocxFingerprint.status).toBe(400)
    expect(sqlite.prepare("SELECT count FROM docx_exports WHERE user_id = 'user-1'").get())
      .toMatchObject({ count: 1 })
    const docxPermitRetry = await app.request("/api/exports/check-docx", {
      method: "POST",
      headers: { Authorization: `Bearer ${credential.accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ operationId: "docx-export-operation-001", requestHash: "a".repeat(64) }),
    }, env)
    expect(await docxPermitRetry.json()).toEqual({ allowed: true, remaining: 49 })
    expect(sqlite.prepare("SELECT count FROM docx_exports WHERE user_id = 'user-1'").get())
      .toMatchObject({ count: 1 })
    const docxReuse = await app.request("/api/exports/check-docx", {
      method: "POST",
      headers: { Authorization: `Bearer ${credential.accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ operationId: "docx-export-operation-001", requestHash: "b".repeat(64) }),
    }, env)
    expect(docxReuse.status).toBe(409)
    expect(await docxReuse.json()).toMatchObject({ code: "OPERATION_ID_REUSED" })
    expect(sqlite.prepare("SELECT count FROM docx_exports WHERE user_id = 'user-1'").get())
      .toMatchObject({ count: 1 })
    const exportWithWrongScope = await app.request("/api/exports/check-docx", {
      method: "POST",
      headers: { Authorization: `Bearer ${unrelatedToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ operationId: "docx-export-operation-002", requestHash: "c".repeat(64) }),
    }, env)
    expect(exportWithWrongScope.status).toBe(403)
    const bearerAccountDelete = await app.request("/api/auth/delete-account", {
      method: "POST", headers: { Authorization: `Bearer ${credential.accessToken}` },
    }, env)
    expect(bearerAccountDelete.status).toBe(403)
    const aiOnlyToken = await addAgentGrant(sqlite, "user-1", ["ai:execute"], "ai-only")
    const aiOnlyWrite = await app.request("/api/agent/documents", {
      method: "POST",
      headers: { Authorization: `Bearer ${aiOnlyToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    }, env)
    expect(aiOnlyWrite.status).toBe(403)
    expect(await aiOnlyWrite.json()).toMatchObject({ code: "AGENT_SCOPE_DENIED" })
    const bearerRevokesOtherGrant = await app.request("/api/auth/agent-grants/grant-unrelated", {
      method: "DELETE", headers: { Authorization: `Bearer ${credential.accessToken}` },
    }, env)
    expect(bearerRevokesOtherGrant.status).toBe(403)
    const storedToken = sqlite.prepare("SELECT token_hash FROM agent_access_tokens").get() as { token_hash: string }
    expect(storedToken.token_hash).not.toBe(credential.accessToken)

    const rotatedRequest = {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ grantType: "refresh_token", refreshToken: credential.refreshToken, requestId: "retry-request-0001" }),
    }
    const rotated = await app.request("/api/auth/device-token", rotatedRequest, env)
    expect(rotated.status).toBe(200)
    const firstRotation = await rotated.json() as { accessToken: string; refreshToken: string }
    const issuedAt = Date.now()
    vi.spyOn(Date, "now").mockReturnValue(issuedAt + 2_000)
    const rotatedRetry = await app.request("/api/auth/device-token", rotatedRequest, env)
    const retryRotation = await rotatedRetry.json() as { accessToken: string; refreshToken: string }
    expect(retryRotation).toEqual(firstRotation)

    const readOnlyWrite = await app.request("/api/drafts/doc-1", {
      method: "PUT",
      headers: { Authorization: `Bearer ${credential.accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    }, env)
    expect(readOnlyWrite.status).toBe(403)
    expect(await readOnlyWrite.json()).toMatchObject({ code: "AGENT_SCOPE_DENIED" })

    const revoke = await app.request(`/api/auth/agent-grants/${credential.grant.id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${credential.accessToken}` },
    }, env)
    expect(revoke.status).toBe(200)
    const revokedRead = await app.request("/api/agent/capabilities", {
      headers: { Authorization: `Bearer ${credential.accessToken}` },
    }, env)
    expect(revokedRead.status).toBe(401)
    expect(sqlite.prepare("SELECT revoked_at FROM agent_grants WHERE id='grant-unrelated'").get())
      .toMatchObject({ revoked_at: null })
  })

  it("revokes all agent credentials when an account is deactivated", async () => {
    const { sqlite, db } = createD1()
    const sessionId = addUser(sqlite, "deleting-user")
    const { bucket } = makeBucket()
    const env = makeEnv(db, bucket)
    const token = await addAgentGrant(sqlite, "deleting-user", ["documents:read"], "account-deletion")

    const deleted = await app.request("/api/auth/delete-account", {
      method: "POST", headers: cookieHeaders(sessionId),
    }, env)
    expect(deleted.status).toBe(200)
    expect(sqlite.prepare("SELECT deleted_at FROM users WHERE id='deleting-user'").get())
      .toMatchObject({ deleted_at: expect.any(Number) })
    expect(sqlite.prepare("SELECT revoked_at FROM agent_grants WHERE user_id='deleting-user'").get())
      .toMatchObject({ revoked_at: expect.any(Number) })

    const revokedToken = await app.request("/api/agent/capabilities", {
      headers: { Authorization: `Bearer ${token}` },
    }, env)
    expect(revokedToken.status).toBe(401)
  })

  it("commits native operations with a CAS receipt and same-transaction feed event", async () => {
    const { sqlite, db } = createD1()
    addUser(sqlite)
    const { bucket, objects } = makeBucket()
    const env = makeEnv(db, bucket)
    const document = makeDocument()
    const objectKey = "drafts/user-1/doc-1/draft.json"
    objects.set(objectKey, JSON.stringify(document))
    sqlite.prepare(`INSERT INTO drafts (id,user_id,title,updated_at,created_at,version,node_count,document_version,object_key)
      VALUES ('doc-1','user-1',?,1,1,1,1,2,?)`).run(document.title, objectKey)

    const token = `uat_${"a".repeat(43)}`
    const tokenHash = await hashSecret(token)
    sqlite.prepare(`INSERT INTO agent_grants (id,user_id,name,scopes_json,created_at) VALUES
      ('grant-1','user-1','Integration',?,1)`).run(JSON.stringify(["documents:read", "documents:write", "documents:delete"]))
    sqlite.prepare(`INSERT INTO agent_access_tokens (token_hash,grant_id,user_id,created_at,expires_at)
      VALUES (?, 'grant-1','user-1',1,?)`).run(tokenHash, Date.now() + 86_400_000)
    const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }
    const target = { kind: "cloud", profile: "personal", documentId: "doc-1" }
    const revision = await documentRevision(document)
    const envelopes = ["First concurrent title", "Second concurrent title"].map((title, index) => ({
      apiVersion: 1,
      operationId: `operation-concurrent-${index + 1}`,
      target,
      expectedRevision: { revision, serverVersion: 1 },
      operations: [{ name: "setTitle", args: { title } }],
    }))

    const responses = await Promise.all(envelopes.map((body) => app.request("/api/agent/documents/doc-1/operations", {
      method: "POST", headers, body: JSON.stringify(body),
    }, env)))
    expect(responses.map((response) => response.status)).toEqual([200, 200])
    const outcomes = await Promise.all(responses.map((response) => response.json() as Promise<{ ok: boolean; operationId?: string; error?: { code: string } }>))
    expect(outcomes.filter((outcome) => outcome.ok)).toHaveLength(1)
    expect(outcomes.filter((outcome) => !outcome.ok)).toHaveLength(1)
    expect(outcomes.find((outcome) => !outcome.ok)?.error?.code).toMatch(/^(CONFLICT|STALE_REVISION)$/)
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM document_operation_receipts").get()).toMatchObject({ count: 1 })
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM draft_change_events WHERE event_type='document.saved'").get()).toMatchObject({ count: 1 })

    const winner = outcomes.find((outcome) => outcome.ok)
    const retryEnvelope = envelopes.find((envelope) => envelope.operationId === winner?.operationId)
    expect(retryEnvelope).toBeDefined()
    const replay = await app.request("/api/agent/documents/doc-1/operations", {
      method: "POST", headers, body: JSON.stringify(retryEnvelope),
    }, env)
    expect(await replay.json()).toMatchObject({ ok: true, operationId: winner?.operationId, serverVersion: 2 })

    const receipt = await app.request(`/api/agent/operations/${winner?.operationId}?documentId=doc-1&profile=personal`, {
      headers: { Authorization: `Bearer ${token}` },
    }, env)
    expect(receipt.status).toBe(200)
    expect(await receipt.json()).toMatchObject({ operationId: winner?.operationId, result: { ok: true, serverVersion: 2 } })

    const feed = await app.request("/api/changes", { headers: { Authorization: `Bearer ${token}` } }, env)
    expect(feed.status).toBe(200)
    expect(await feed.json()).toMatchObject({ changes: [{ type: "document.saved", operationId: winner?.operationId }], resetRequired: false })

    const staleRead = await app.request("/api/drafts/doc-1?minimumVersion=3", {
      headers: { Authorization: `Bearer ${token}` },
    }, env)
    expect(staleRead.status).toBe(425)
    const visibleRead = await app.request("/api/drafts/doc-1?minimumVersion=2", {
      headers: { Authorization: `Bearer ${token}` },
    }, env)
    expect(visibleRead.status).toBe(200)
    expect(await visibleRead.json()).toMatchObject({ _version: 2 })
  })

  it("expands Markdown operations on the cloud route with deterministic IDs, idempotent replay and ID collision errors", async () => {
    const { sqlite, db } = createD1()
    addUser(sqlite)
    const { bucket, objects } = makeBucket()
    const env = makeEnv(db, bucket)
    const document = makeDocument()
    const objectKey = "drafts/user-1/doc-1/draft.json"
    objects.set(objectKey, JSON.stringify(document))
    sqlite.prepare(`INSERT INTO drafts (id,user_id,title,updated_at,created_at,version,node_count,document_version,object_key)
      VALUES ('doc-1','user-1',?,1,1,1,1,2,?)`).run(document.title, objectKey)
    const token = await addAgentGrant(sqlite, "user-1", ["documents:read", "documents:write"], "markdown")
    const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }
    const target = { kind: "cloud", profile: "personal", documentId: "doc-1" }
    const revision = await documentRevision(document)
    const post = (body: unknown) => app.request("/api/agent/documents/doc-1/operations", { method: "POST", headers, body: JSON.stringify(body) }, env)

    const envelope = {
      apiVersion: 1, operationId: "markdown-insert-1", target, expectedRevision: { revision, serverVersion: 1 },
      operations: [{ name: "insertMarkdown", args: { afterId: "paragraph-1", markdown: "## Findings {#sec-findings}\n\nSee [@nobody] and @sec-findings.\n\n$$\nx^2\n$$ {#eq-square}" } }],
    }
    const first = await (await post(envelope)).json() as { ok: boolean; revision: string; changes: { inserted: string[] }; diagnostics: Array<{ code: string; path?: string[] }> }
    expect(first).toMatchObject({ ok: true, serverVersion: 2, changes: { inserted: expect.arrayContaining(["sec-findings", "eq-square"]) } })
    expect(first.diagnostics.map((item) => item.code)).toContain("citation-without-bibliography")
    const stored = JSON.parse(objects.get(sqlite.prepare("SELECT object_key FROM drafts WHERE id='doc-1'").get()!.object_key as string)!) as { content: Array<{ id: string }> }
    expect(stored.content.map((node) => node.id).slice(0, 2)).toEqual(["paragraph-1", "sec-findings"])
    expect(stored.content.slice(2).every((node) => /^md-[0-9a-f]{8}-\d+$/.test(node.id) || node.id === "eq-square")).toBe(true)

    expect(await (await post(envelope)).json()).toEqual(first)
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM document_operation_receipts").get()).toMatchObject({ count: 1 })
    const reused = await (await post({ ...envelope, operations: [{ name: "insertMarkdown", args: { markdown: "Other" } }] })).json()
    expect(reused).toMatchObject({ ok: false, error: { code: "OPERATION_ID_REUSED" } })

    const collision = await (await post({
      ...envelope, operationId: "markdown-insert-2", expectedRevision: { revision: first.revision, serverVersion: 2 },
      operations: [{ name: "insertMarkdown", args: { markdown: "Again {#sec-findings}" } }],
    })).json()
    expect(collision).toMatchObject({ ok: false, error: { code: "INVALID_INPUT", message: expect.stringContaining("{#sec-findings}") } })
  })

  describe("cloud writes run the shared document check", () => {
    const setup = async (suffix: string) => {
      const { sqlite, db } = createD1()
      addUser(sqlite)
      const { bucket, objects } = makeBucket()
      const env = makeEnv(db, bucket)
      const document = makeDocument()
      const objectKey = "drafts/user-1/doc-1/draft.json"
      objects.set(objectKey, JSON.stringify(document))
      sqlite.prepare(`INSERT INTO drafts (id,user_id,title,updated_at,created_at,version,node_count,document_version,object_key)
        VALUES ('doc-1','user-1',?,1,1,1,1,2,?)`).run(document.title, objectKey)
      const token = await addAgentGrant(sqlite, "user-1", ["documents:read", "documents:write"], suffix)
      const revision = await documentRevision(document)
      const post = (operationId: string, nodes: unknown[]) => app.request("/api/agent/documents/doc-1/operations", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          apiVersion: 1, operationId, target: { kind: "cloud", profile: "personal", documentId: "doc-1" },
          expectedRevision: { revision, serverVersion: 1 }, operations: [{ name: "insertNodes", args: { nodes } }],
        }),
      }, env)
      return { post, objects, sqlite }
    }
    const NODES = [
      { id: "bad-eq", type: "equation", texExpression: "\\foobar{x} + 1", children: [{ text: "" }] },
      { id: "inline", type: "p", children: [{ type: "ref", target: "missing", children: [{ text: "" }] }, { type: "inline_equation", texExpression: "\\bazqux y", children: [{ text: "" }] }, { type: "inline_equation", texExpression: "\\bazqux y", children: [{ text: "" }] }] },
      { id: "note", type: "callout", children: [{ id: "note-p", type: "p", children: [{ text: "Aside" }] }] },
    ]

    it("returns reference, equation and academic diagnostics, once per block, in a fixed order", async () => {
      const { post } = await setup("check-ok")
      const result = await (await post("check-write-1", NODES)).json() as { ok: boolean; diagnostics: Array<{ code: string; severity: string; path?: string[] }> }
      expect(result.ok).toBe(true)
      expect(result.diagnostics.map((item) => [item.code, item.severity, item.path])).toEqual([
        ["reference-unresolved", "error", ["inline"]],
        ["equation-unconvertible", "error", ["bad-eq"]],
        ["equation-unconvertible", "error", ["inline"]],
        ["academic-avoid", "info", ["note"]],
      ])
    })

    it("still commits the write with reference-only diagnostics when the lazily loaded checker throws", async () => {
      vi.doMock("@underleaf/document-export/document-check", () => ({
        checkDocument: () => { throw new Error("checker exploded") },
      }))
      try {
        const { post, objects, sqlite } = await setup("check-throws")
        const response = await post("check-write-2", NODES)
        expect(response.status).toBe(200)
        const result = await response.json() as { ok: boolean; applied: boolean; diagnostics: Array<{ code: string }> }
        expect(result).toMatchObject({ ok: true, applied: true })
        expect(result.diagnostics.map((item) => item.code)).toEqual(["reference-unresolved"])
        const stored = JSON.parse(objects.get(sqlite.prepare("SELECT object_key FROM drafts WHERE id='doc-1'").get()!.object_key as string)!) as { content: Array<{ id: string }> }
        expect(stored.content.map((node) => node.id)).toEqual(expect.arrayContaining(["bad-eq", "inline", "note"]))
      } finally {
        vi.doUnmock("@underleaf/document-export/document-check")
      }
    })
  })

  it("keeps local connection names separate from the server collection through authenticated adapters", async () => {
    const { sqlite, db } = createD1()
    addUser(sqlite)
    const { bucket } = makeBucket()
    const env = makeEnv(db, bucket)
    const token = await addAgentGrant(sqlite, "user-1", ["documents:read", "documents:write", "documents:delete"], "named-profile")
    const directory = await mkdtemp(path.join(tmpdir(), "underleaf-cloud-profile-"))
    try {
      const profiles = new ProfileStore(directory)
      await profiles.save({ name: "default", apiUrl: "https://underleaf.test" })
      await profiles.save({ name: "development", apiUrl: "https://underleaf.test" })
      const credential: StoredCredential = {
        accessToken: token, tokenType: "Bearer", expiresIn: 3600, expiresAt: Date.now() + 3_600_000,
        refreshToken: "unused-test-refresh", scope: "documents:read documents:write documents:delete",
        grant: { id: "named-profile", name: "Test" }, user: { id: "user-1", email: "user-1@example.test", name: "Test User" },
      }
      const credentials: CredentialStore = { get: async () => credential, set: async () => { throw new Error("Refresh should not run") }, delete: async () => undefined }
      const auth = new AuthService({ profiles, credentials, fetch: async (input, init) => app.request(new Request(input, init), undefined, env) })
      const lifecycle = new CloudLifecycle(auth)
      const documents = new CloudDocuments(auth)
      const actor = { source: "cli" as const, principalId: "user-1" }
      const created = await lifecycle.create({ scope: { kind: "cloud", profile: "default" }, title: "Named profile", operationId: "profile-create", actor })
      expect(created.target).toMatchObject({ kind: "cloud", profile: "default" })
      const read = await documents.read(created.target)
      if (read.kind !== "found") throw new Error("Created cloud document was not readable")
      const changed = await documents.apply({ apiVersion: 1, target: created.target, operationId: "profile-edit", expectedRevision: { revision: read.snapshot.revision, serverVersion: read.snapshot.serverVersion }, operations: [{ name: "setTitle", args: { title: "Edited through default" } }] })
      expect(changed).toMatchObject({ ok: true, target: created.target })
      expect(await documents.findMutationReceipt(created.target, "profile-edit")).toMatchObject({ result: { ok: true, target: created.target } })
      const listed = await lifecycle.list({ scope: { kind: "cloud", profile: "development" }, limit: 20 }, actor)
      expect(listed.documents).toContainEqual(expect.objectContaining({ target: { ...created.target, profile: "development" }, title: "Edited through default" }))
      const current = await documents.read(created.target)
      if (current.kind !== "found") throw new Error("Edited cloud document was not readable")
      const trashed = await lifecycle.trash({ target: created.target, expectedRevision: { revision: current.snapshot.revision, serverVersion: current.snapshot.serverVersion }, operationId: "profile-trash", actor })
      expect(trashed).toMatchObject({ ok: true, target: created.target })
    } finally { await rm(directory, { recursive: true, force: true }) }
  })

  it("allocates blank creation identity and timestamps once across concurrent requests and retries", async () => {
    const { sqlite, db } = createD1()
    addUser(sqlite)
    const { bucket } = makeBucket()
    const env = makeEnv(db, bucket)
    const token = await addAgentGrant(sqlite, "user-1", ["documents:read", "documents:write"], "blank-create")
    const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" }
    const request = { scope: { kind: "cloud", profile: "personal" }, operationId: "blank-create-001", title: "Created once" }
    const create = (body = request) => app.request("/api/agent/documents", { method: "POST", headers, body: JSON.stringify(body) }, env)
    const responses = await Promise.all([create(), create()])
    expect(responses.map((response) => response.status)).toEqual([200, 200])
    const results = await Promise.all(responses.map((response) => response.json()))
    expect(results[1]).toEqual(results[0])
    const replay = await create()
    expect(replay.status).toBe(200)
    expect(await replay.json()).toEqual(results[0])
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM drafts WHERE user_id='user-1'").get()).toMatchObject({ count: 1 })
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM draft_change_events WHERE user_id='user-1' AND event_type='document.saved'").get()).toMatchObject({ count: 1 })
    const changed = await create({ ...request, title: "Different request" })
    expect(changed.status).toBe(200)
    expect(await changed.json()).toMatchObject({ ok: false, error: { code: "OPERATION_ID_REUSED" } })
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM drafts WHERE user_id='user-1'").get()).toMatchObject({ count: 1 })
  })

  it("deduplicates concurrent cloud duplicate requests with one target, receipt, object, and feed event", async () => {
    const { sqlite, db } = createD1()
    addUser(sqlite)
    const { bucket, objects } = makeBucket()
    const env = makeEnv(db, bucket)
    const token = await addAgentGrant(sqlite, "user-1", ["documents:read", "documents:write"], "duplicate-race")
    const document = makeDocument()
    const sourceKey = "drafts/user-1/doc-1/draft.json"
    objects.set(sourceKey, JSON.stringify(document))
    sqlite.prepare(`INSERT INTO drafts (id,user_id,title,updated_at,created_at,version,node_count,document_version,object_key)
      VALUES ('doc-1','user-1',?,1,1,1,1,2,?)`).run(document.title, sourceKey)
    const requestBody = {
      target: { kind: "cloud", profile: "personal", documentId: "doc-1" },
      expectedRevision: { revision: await documentRevision(document), serverVersion: 1 },
      operationId: "duplicate-concurrent-001",
    }
    const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }

    const responses = await Promise.all([
      app.request("/api/agent/documents/doc-1/duplicate", { method: "POST", headers, body: JSON.stringify(requestBody) }, env),
      app.request("/api/agent/documents/doc-1/duplicate", { method: "POST", headers, body: JSON.stringify(requestBody) }, env),
    ])
    expect(responses.map((response) => response.status)).toEqual([200, 200])
    const outcomes = await Promise.all(responses.map((response) => requestJson<{
      ok: boolean
      operationId?: string
      target?: { documentId: string }
      error?: { code: string }
    }>(response)))
    expect(outcomes).toEqual([
      expect.objectContaining({ ok: true, operationId: requestBody.operationId }),
      expect.objectContaining({ ok: true, operationId: requestBody.operationId }),
    ])
    const duplicateId = outcomes[0]?.target?.documentId
    expect(duplicateId).toBeTruthy()
    expect(outcomes[1]?.target?.documentId).toBe(duplicateId)
    expect(duplicateId).not.toBe("doc-1")
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM drafts WHERE user_id='user-1'").get()).toMatchObject({ count: 2 })
    expect(sqlite.prepare(`SELECT COUNT(*) AS count FROM document_lifecycle_claims
      WHERE user_id='user-1' AND resource_id='doc-1' AND operation_id=?`).get(requestBody.operationId)).toMatchObject({ count: 1 })
    expect(sqlite.prepare(`SELECT COUNT(*) AS count FROM document_lifecycle_receipts
      WHERE user_id='user-1' AND resource_id='doc-1' AND operation_id=?`).get(requestBody.operationId)).toMatchObject({ count: 1 })
    expect(sqlite.prepare(`SELECT COUNT(*) AS count FROM draft_change_events
      WHERE user_id='user-1' AND draft_id=? AND event_type='document.saved'`).get(duplicateId)).toMatchObject({ count: 1 })
    const duplicateRow = sqlite.prepare("SELECT object_key FROM drafts WHERE id=? AND user_id='user-1'")
      .get(duplicateId) as { object_key: string }
    expect([...objects.keys()].filter((key) => key === duplicateRow.object_key)).toHaveLength(1)
    const duplicateDocument = JSON.parse(objects.get(duplicateRow.object_key) ?? "null") as {
      id?: string
      createdAt?: string
      updatedAt?: string
    }
    expect(duplicateDocument).toMatchObject({ id: duplicateId })
    expect(duplicateDocument.createdAt).toBe(duplicateDocument.updatedAt)

    const reused = await app.request("/api/agent/documents/doc-1/duplicate", {
      method: "POST",
      headers,
      body: JSON.stringify({ ...requestBody, expectedRevision: { ...requestBody.expectedRevision, revision: "sha256:changed" } }),
    }, env)
    expect(await reused.json()).toMatchObject({ ok: false, error: { code: "OPERATION_ID_REUSED" } })
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM drafts WHERE user_id='user-1'").get()).toMatchObject({ count: 2 })
  })

  it("records both change events when concurrent metadata patches update independent fields", async () => {
    const { sqlite, db } = createD1()
    const sessionId = addUser(sqlite)
    const { bucket } = makeBucket()
    const env = makeEnv(db, bucket)
    sqlite.prepare(`INSERT INTO drafts (id,user_id,title,updated_at,created_at,version,node_count,document_version,object_key)
      VALUES ('doc-1','user-1','Initial title',1,1,1,1,2,'drafts/user-1/doc-1/draft.json')`).run()

    const raceDatabase = db as unknown as { batch(statements: BoundStatement[]): Promise<Array<{ meta: { changes: number } }>> }
    const originalBatch = raceDatabase.batch.bind(raceDatabase)
    let arrivals = 0
    let releaseBoth: (() => void) | undefined
    const bothArrived = new Promise<void>((resolve) => { releaseBoth = resolve })
    raceDatabase.batch = async (statements) => {
      arrivals += 1
      if (arrivals === 2) releaseBoth?.()
      await bothArrived
      return originalBatch(statements)
    }

    const headers = { ...cookieHeaders(sessionId), "Content-Type": "application/json" }
    const responses = await Promise.all([
      app.request("/api/drafts/metadata", {
        method: "PATCH", headers, body: JSON.stringify({ ids: ["doc-1"], starred: true }),
      }, env),
      app.request("/api/drafts/metadata", {
        method: "PATCH", headers, body: JSON.stringify({ ids: ["doc-1"], trashed: true }),
      }, env),
    ])
    expect(responses.map((response) => response.status)).toEqual([200, 200])
    expect(sqlite.prepare("SELECT starred_at, trashed_at FROM drafts WHERE id='doc-1'").get())
      .toMatchObject({ starred_at: expect.any(Number), trashed_at: expect.any(Number) })
    const events = sqlite.prepare(`SELECT payload_json FROM draft_change_events
      WHERE user_id='user-1' AND draft_id='doc-1' AND event_type='document.metadata_updated'
      ORDER BY sequence`).all() as Array<{ payload_json: string }>
    expect(events).toHaveLength(2)
    expect(events.map((event) => JSON.parse(event.payload_json))).toEqual(expect.arrayContaining([
      expect.objectContaining({ starred: true, trashed: false }),
      expect.objectContaining({ starred: false, trashed: true }),
    ]))
  })

  it("guards personal template create, update, delete, replay, and outbox writes", async () => {
    const { sqlite, db } = createD1()
    addUser(sqlite)
    const { bucket } = makeBucket()
    const env = makeEnv(db, bucket)
    const token = await addAgentGrant(sqlite, "user-1", ["templates:read", "templates:write"], "templates")
    const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }
    const initialPayload = {
      id: "personal-1",
      name: "Research template",
      description: "Native template",
      content: [],
      pdfDefaults: { paperSize: "A4" },
      variables: [{ key: "author", value: "Ada" }],
      styleDefaults: { accent: "blue" },
      preamble: "#let title = \"Research\"",
      operationId: "template-save-0001",
    }

    const created = await app.request("/api/templates", {
      method: "POST", headers, body: JSON.stringify(initialPayload),
    }, env)
    expect(created.status).toBe(200)
    const createdResult = await created.json() as { revision: string; replayed: boolean }
    expect(createdResult.revision).toBe(await templateRevision(initialPayload))
    expect(createdResult.replayed).toBe(false)
    expect(sqlite.prepare("SELECT json_extract(data_json, '$.variables[0].value') AS value FROM personal_templates").get())
      .toMatchObject({ value: "Ada" })

    const createReplay = await app.request("/api/templates", {
      method: "POST", headers, body: JSON.stringify(initialPayload),
    }, env)
    expect(await createReplay.json()).toMatchObject({ operationId: "template-save-0001", replayed: true })

    const reusedOperation = await app.request("/api/templates", {
      method: "POST", headers, body: JSON.stringify({ ...initialPayload, name: "Changed data" }),
    }, env)
    expect(reusedOperation.status).toBe(409)
    expect(await reusedOperation.json()).toMatchObject({ code: "OPERATION_ID_REUSED" })

    const updatePayload = {
      ...initialPayload,
      name: "Updated research template",
      operationId: "template-update-0001",
      expectedRevision: createdResult.revision,
    }
    const updated = await app.request("/api/templates", {
      method: "POST", headers, body: JSON.stringify(updatePayload),
    }, env)
    expect(updated.status).toBe(200)
    const updatedResult = await updated.json() as { revision: string; replayed: boolean }
    expect(updatedResult.revision).not.toBe(createdResult.revision)

    const staleUpdate = await app.request("/api/templates", {
      method: "POST", headers,
      body: JSON.stringify({ ...updatePayload, name: "Stale overwrite", operationId: "template-update-stale", expectedRevision: createdResult.revision }),
    }, env)
    expect(staleUpdate.status).toBe(409)
    expect(await staleUpdate.json()).toMatchObject({ code: "STALE_REVISION" })

    const deletePayload = { operationId: "template-delete-0001", expectedRevision: updatedResult.revision }
    const deleted = await app.request("/api/templates/personal-1", {
      method: "DELETE", headers, body: JSON.stringify(deletePayload),
    }, env)
    expect(deleted.status).toBe(200)
    expect(await deleted.json()).toMatchObject({ success: true, replayed: false })
    const deleteReplay = await app.request("/api/templates/personal-1", {
      method: "DELETE", headers, body: JSON.stringify(deletePayload),
    }, env)
    expect(await deleteReplay.json()).toMatchObject({ success: true, replayed: true })
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM personal_templates WHERE user_id='user-1'").get())
      .toMatchObject({ count: 0 })
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM draft_change_events WHERE user_id='user-1' AND event_type LIKE 'template.%'").get())
      .toMatchObject({ count: 3 })
  })

  it("guards marketplace publish/update/delete and makes upvote retries idempotent", async () => {
    const { sqlite, db } = createD1()
    addUser(sqlite, "publisher")
    addUser(sqlite, "voter")
    sqlite.prepare("UPDATE users SET plan='premium' WHERE id='publisher'").run()
    const { bucket } = makeBucket()
    const env = makeEnv(db, bucket)
    const publisherToken = await addAgentGrant(sqlite, "publisher", ["templates:read", "templates:publish"], "publisher")
    const voterToken = await addAgentGrant(sqlite, "voter", ["templates:read", "templates:write"], "voter")
    const publisherHeaders = { Authorization: `Bearer ${publisherToken}`, "Content-Type": "application/json" }
    const voterHeaders = { Authorization: `Bearer ${voterToken}`, "Content-Type": "application/json" }
    const payload = {
      id: "market-1", name: "Published template", description: "Published description", content: [],
      pdfDefaults: { paperSize: "A4" }, variables: [{ key: "institution", value: "Example" }],
      styleDefaults: { accent: "green" }, preamble: "#let x = 1", tags: ["research"],
      operationId: "market-publish-0001",
    }
    const published = await app.request("/api/templates/marketplace", {
      method: "POST", headers: publisherHeaders, body: JSON.stringify(payload),
    }, env)
    expect(published.status).toBe(201)
    const publishedResult = await published.json() as { revision: string; replayed: boolean }
    expect(publishedResult.replayed).toBe(false)
    expect(sqlite.prepare("SELECT json_extract(variables, '$[0].value') AS value FROM marketplace_templates WHERE id='market-1'").get())
      .toMatchObject({ value: "Example" })

    const publishReplay = await app.request("/api/templates/marketplace", {
      method: "POST", headers: publisherHeaders, body: JSON.stringify(payload),
    }, env)
    expect(await publishReplay.json()).toMatchObject({ operationId: "market-publish-0001", replayed: true })

    const updatePayload = {
      ...payload, name: "Updated marketplace template", operationId: "market-update-0001",
      expectedRevision: publishedResult.revision,
    }
    const updated = await app.request("/api/templates/marketplace", {
      method: "POST", headers: publisherHeaders, body: JSON.stringify(updatePayload),
    }, env)
    expect(updated.status).toBe(200)
    const updatedResult = await updated.json() as { revision: string }

    const staleUpdate = await app.request("/api/templates/marketplace", {
      method: "POST", headers: publisherHeaders,
      body: JSON.stringify({ ...updatePayload, name: "Stale marketplace overwrite", operationId: "market-stale-0001" }),
    }, env)
    expect(staleUpdate.status).toBe(409)
    expect(await staleUpdate.json()).toMatchObject({ code: "STALE_REVISION" })

    const upvoteBody = { operationId: "market-upvote-0001" }
    const upvote = await app.request("/api/templates/marketplace/market-1/upvote", {
      method: "POST", headers: voterHeaders, body: JSON.stringify(upvoteBody),
    }, env)
    expect(await upvote.json()).toMatchObject({ upvoted: true, hasUpvoted: true, upvotes: 1, replayed: false })
    const upvoteRetry = await app.request("/api/templates/marketplace/market-1/upvote", {
      method: "POST", headers: voterHeaders, body: JSON.stringify(upvoteBody),
    }, env)
    expect(await upvoteRetry.json()).toMatchObject({ upvoted: true, upvotes: 1, replayed: true })

    const deleteBody = { operationId: "market-delete-0001", expectedRevision: updatedResult.revision }
    const deleted = await app.request("/api/templates/marketplace/market-1", {
      method: "DELETE", headers: publisherHeaders, body: JSON.stringify(deleteBody),
    }, env)
    expect(deleted.status).toBe(200)
    const deleteRetry = await app.request("/api/templates/marketplace/market-1", {
      method: "DELETE", headers: publisherHeaders, body: JSON.stringify(deleteBody),
    }, env)
    expect(await deleteRetry.json()).toMatchObject({ deleted: true, replayed: true })
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM marketplace_templates WHERE id='market-1'").get())
      .toMatchObject({ count: 0 })
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM draft_change_events WHERE user_id='publisher' AND event_type LIKE 'template.%'").get())
      .toMatchObject({ count: 3 })
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM draft_change_events WHERE user_id='voter' AND event_type='template.updated'").get())
      .toMatchObject({ count: 1 })
  })

  it("publishes the authoritative personal template revision and rejects a source race", async () => {
    const { sqlite, db } = createD1()
    addUser(sqlite, "publisher")
    sqlite.prepare("UPDATE users SET plan='premium' WHERE id='publisher'").run()
    const { bucket } = makeBucket()
    const env = makeEnv(db, bucket)
    const token = await addAgentGrant(sqlite, "publisher", ["templates:read", "templates:write", "templates:publish"], "source-publish")
    const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }
    const source = {
      id: "personal-source",
      name: "Authoritative title",
      description: "Saved in personal templates",
      content: [],
      pdfDefaults: { paperSize: "A4" },
      variables: [{ key: "author", value: "Ada" }],
      styleDefaults: { accent: "violet" },
      preamble: "#let author = \"Ada\"",
    }
    sqlite.prepare("INSERT INTO personal_templates (user_id,id,data_json,updated_at) VALUES (?,?,?,?)")
      .run("publisher", source.id, JSON.stringify(source), Date.now())
    sqlite.prepare("INSERT INTO personal_template_migrations (user_id,migration_token,migrated_at) VALUES ('publisher','already-migrated',?)")
      .run(Date.now())
    const sourceRevision = await templateRevision(source)
    const publishBody = {
      sourceTemplateId: source.id,
      expectedSourceRevision: sourceRevision,
      tags: ["from-agent"],
      operationId: "publish-personal-source-1",
    }

    const published = await app.request("/api/templates/marketplace", {
      method: "POST", headers, body: JSON.stringify(publishBody),
    }, env)
    expect(published.status).toBe(201)
    expect(await published.json()).toMatchObject({ operationId: publishBody.operationId, revision: sourceRevision, replayed: false })
    expect(sqlite.prepare(`SELECT name, json_extract(variables, '$[0].value') AS author,
      json_extract(tags, '$[0]') AS tag FROM marketplace_templates WHERE id=?`).get(source.id))
      .toMatchObject({ name: source.name, author: "Ada", tag: "from-agent" })

    const changedSource = { ...source, name: "Changed after first publish" }
    sqlite.prepare("UPDATE personal_templates SET data_json=? WHERE user_id=? AND id=?")
      .run(JSON.stringify(changedSource), "publisher", source.id)
    const replay = await app.request("/api/templates/marketplace", {
      method: "POST", headers, body: JSON.stringify(publishBody),
    }, env)
    expect(await replay.json()).toMatchObject({ operationId: publishBody.operationId, replayed: true })

    const staleSource = await app.request("/api/templates/marketplace", {
      method: "POST", headers,
      body: JSON.stringify({ ...publishBody, operationId: "publish-personal-source-stale" }),
    }, env)
    expect(staleSource.status).toBe(409)
    expect(await staleSource.json()).toMatchObject({ code: "STALE_REVISION" })
    expect(sqlite.prepare("SELECT name FROM marketplace_templates WHERE id=?").get(source.id))
      .toMatchObject({ name: source.name })

    const changedRevision = await templateRevision(changedSource)
    const concurrentSource = { ...changedSource, name: "Concurrent personal edit" }
    const raceDatabase = db as unknown as { batch(statements: BoundStatement[]): Promise<Array<{ meta: { changes: number } }>> }
    const originalBatch = raceDatabase.batch.bind(raceDatabase)
    let racePending = true
    raceDatabase.batch = async (statements) => {
      if (racePending) {
        racePending = false
        sqlite.prepare("UPDATE personal_templates SET data_json=? WHERE user_id=? AND id=?")
          .run(JSON.stringify(concurrentSource), "publisher", source.id)
      }
      return originalBatch(statements)
    }
    const sourceRace = await app.request("/api/templates/marketplace", {
      method: "POST", headers,
      body: JSON.stringify({ sourceTemplateId: source.id, expectedSourceRevision: changedRevision, operationId: "publish-personal-source-race" }),
    }, env)
    expect(sourceRace.status).toBe(409)
    expect(await sourceRace.json()).toMatchObject({ code: "STALE_REVISION" })
    expect(sqlite.prepare("SELECT name FROM marketplace_templates WHERE id=?").get(source.id))
      .toMatchObject({ name: source.name })
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM document_lifecycle_receipts WHERE operation_id='publish-personal-source-race'").get())
      .toMatchObject({ count: 0 })
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM draft_change_events WHERE user_id='publisher' AND event_type='template.published'").get())
      .toMatchObject({ count: 1 })
  })

  it("creates guarded cloud history with version CAS, a durable receipt, and one outbox event", async () => {
    const { sqlite, db } = createD1()
    addUser(sqlite)
    const { bucket, objects } = makeBucket()
    const env = makeEnv(db, bucket)
    const token = await addAgentGrant(sqlite, "user-1", ["history:read", "history:write"], "history")
    const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }
    const document = makeDocument()
    const objectKey = "drafts/user-1/doc-1/draft.json"
    objects.set(objectKey, JSON.stringify(document))
    sqlite.prepare(`INSERT INTO drafts (id,user_id,title,updated_at,created_at,version,node_count,document_version,object_key)
      VALUES ('doc-1','user-1',?,1,1,1,1,2,?)`).run(document.title, objectKey)

    const expectedRevision = { revision: await documentRevision(document), serverVersion: 1 }
    const reason = "Pre-edit checkpoint"
    const requestHash = await digest({ documentId: "doc-1", expectedRevision, reason })
    const snapshotBody = {
      id: "agent-snapshot-history-1", draftId: "doc-1", timestamp: Date.now(),
      data: { title: document.title, content: document.content, publishing: document.publishing, variables: document.variables },
      label: reason, type: "manual_save", operationId: "history-create-0001", expectedRevision, requestHash,
    }
    const saved = await app.request("/api/drafts/doc-1/snapshots", {
      method: "POST", headers, body: JSON.stringify(snapshotBody),
    }, env)
    expect(saved.status).toBe(200)
    expect(await saved.json()).toMatchObject({ success: true, operationId: "history-create-0001", requestHash, replayed: false })

    const replay = await app.request("/api/drafts/doc-1/snapshots", {
      method: "POST", headers, body: JSON.stringify(snapshotBody),
    }, env)
    expect(await replay.json()).toMatchObject({ success: true, operationId: "history-create-0001", replayed: true })
    expect(sqlite.prepare("SELECT request_hash FROM version_snapshots WHERE id='agent-snapshot-history-1'").get())
      .toMatchObject({ request_hash: requestHash })
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM draft_change_events WHERE user_id='user-1' AND event_type='history.snapshot_created'").get())
      .toMatchObject({ count: 1 })
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM document_lifecycle_receipts WHERE resource_id='history.snapshot:doc-1'").get())
      .toMatchObject({ count: 1 })

    const changedDocument = makeDocument("doc-1", "Changed after checkpoint")
    const nextObjectKey = "drafts/user-1/doc-1/version-2.json"
    objects.set(nextObjectKey, JSON.stringify(changedDocument))
    sqlite.prepare("UPDATE drafts SET version=2, object_key=?, title=? WHERE id='doc-1' AND user_id='user-1'")
      .run(nextObjectKey, changedDocument.title)
    const staleBody = {
      ...snapshotBody,
      id: "agent-snapshot-history-stale",
      operationId: "history-create-stale",
      requestHash: await digest({ documentId: "doc-1", expectedRevision, reason }),
    }
    const stale = await app.request("/api/drafts/doc-1/snapshots", {
      method: "POST", headers, body: JSON.stringify(staleBody),
    }, env)
    expect(stale.status).toBe(409)
    expect(await stale.json()).toMatchObject({ code: "STALE_REVISION" })
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM version_snapshots WHERE draft_id='doc-1'").get())
      .toMatchObject({ count: 1 })
  })
})
