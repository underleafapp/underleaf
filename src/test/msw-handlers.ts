import { http, HttpResponse } from "msw"
import type { VersionSnapshot, DraftMeta } from "@/lib/draft-storage"
import type { PdfOptions } from "@/lib/api"

const BASE = "/api"

interface DraftDbRow {
  id: string
  title: string
  blocks: unknown[]
  selectedId: string | null
  pdfOptions: PdfOptions
  template?: string
  agentSessionId?: string
  variables?: unknown[]
  updatedAt: number
  version: number
  userId: string
}

interface ChatSessionRow {
  id: string
  draftId: string
  userId: string
  messages: unknown[]
  blocksVersion: string
  title: string
  status: string
  createdAt: number
  updatedAt: number
}

let _idCounter = 0
function nextId(): string {
  return `test-id-${++_idCounter}`
}

export function resetIdCounter(): void {
  _idCounter = 0
}

class TestDb {
  drafts = new Map<string, DraftDbRow>()
  snapshots = new Map<string, VersionSnapshot>()
  sessions = new Map<string, ChatSessionRow>()
  images = new Map<string, Blob>()
  users = new Map<string, { id: string; email: string; name: string | null; plan: string }>()
  idempotency = new Set<string>()
  subscriptions = new Map<string, { userId: string; status: string; plan: string }>()
  currentUserId = "test-user-id"
  waitlistJoinCount = 0

  reset() {
    this.drafts.clear()
    this.snapshots.clear()
    this.sessions.clear()
    this.images.clear()
    this.users.clear()
    this.idempotency.clear()
    this.subscriptions.clear()
    this.currentUserId = "test-user-id"
    this.waitlistJoinCount = 0
    resetIdCounter()
  }

  findUser(email: string) {
    return Array.from(this.users.values()).find(u => u.email === email) ?? null
  }

  userSubscriptions(userId: string) {
    return Array.from(this.subscriptions.values()).filter(s => s.userId === userId)
  }
}

export const testDb = new TestDb()

export function getUserIdFromRequest(request: Request): string {
  return request.headers.get("x-user-id") || testDb.currentUserId
}

export const handlers = [
  // ── Auth ─────────────────────────────────────
  http.get(`${BASE}/auth/me`, () => {
    const user = testDb.users.get(testDb.currentUserId) ?? testDb.users.get("authenticated-user")
    if (user) {
      return HttpResponse.json({ user, waitlist: null })
    }
    return HttpResponse.json({ user: null, waitlist: null })
  }),

  http.post(`${BASE}/auth/signout`, () => {
    testDb.currentUserId = "anonymous-" + nextId()
    return HttpResponse.json({ success: true })
  }),

  http.post(`${BASE}/auth/claim-session`, async ({ request }) => {
    const body = (await request.json()) as { sessionId: string }
    testDb.currentUserId = "authenticated-user"
    if (!testDb.users.has("authenticated-user")) {
      testDb.users.set("authenticated-user", { id: "authenticated-user", email: "test@test.com", name: "Test", plan: "free" })
    }
    return HttpResponse.json({ success: true, sessionId: body.sessionId })
  }),

  // ── Drafts ───────────────────────────────────
  http.get(`${BASE}/drafts`, () => {
    const drafts: DraftMeta[] = Array.from(testDb.drafts.values())
      .filter(d => d.userId === testDb.currentUserId)
      .map(d => ({ id: d.id, title: d.title, updatedAt: d.updatedAt, blockCount: (d.blocks as unknown[]).length }))
      .sort((a, b) => b.updatedAt - a.updatedAt)
    return HttpResponse.json({ drafts })
  }),

  http.post(`${BASE}/drafts`, async ({ request }) => {
    const body = (await request.json()) as { title: string }
    const id = nextId()
    testDb.drafts.set(id, {
      id, title: body.title, blocks: [], selectedId: null, pdfOptions: {} as PdfOptions,
      updatedAt: Date.now(), version: 1, userId: testDb.currentUserId,
    })
    return HttpResponse.json({ id, title: body.title }, { status: 201 })
  }),

  // Must be before /drafts/:id to avoid conflict
  http.get(`${BASE}/drafts/snapshots`, () => {
    return HttpResponse.json({ snapshots: Array.from(testDb.snapshots.values()) })
  }),

  http.get(`${BASE}/drafts/:id`, ({ params }) => {
    const d = testDb.drafts.get(params.id as string)
    if (!d) return new HttpResponse(null, { status: 404 })
    if (d.userId !== testDb.currentUserId) return new HttpResponse(null, { status: 403 })
    return HttpResponse.json({
      title: d.title, pdfOptions: d.pdfOptions, blocks: d.blocks,
      selectedId: d.selectedId, template: d.template, agentSessionId: d.agentSessionId,
      updatedAt: d.updatedAt, _version: d.version,
    })
  }),

  http.put(`${BASE}/drafts/:id`, async ({ params, request }) => {
    const body = (await request.json()) as {
      title: string; blocks: unknown[]; selectedId: string | null
      pdfOptions: PdfOptions; template?: string; agentSessionId?: string
      variables?: unknown[]; updatedAt: number
    }
    const existing = testDb.drafts.get(params.id as string)
    if (existing && existing.userId !== testDb.currentUserId) {
      return HttpResponse.json({ error: "Forbidden" }, { status: 403 })
    }
    const version = existing ? existing.version + 1 : 1
    testDb.drafts.set(params.id as string, {
      id: params.id as string, title: body.title, blocks: body.blocks,
      selectedId: body.selectedId, pdfOptions: body.pdfOptions,
      template: body.template, agentSessionId: body.agentSessionId,
      variables: body.variables, updatedAt: body.updatedAt,
      version, userId: testDb.currentUserId,
    })
    return HttpResponse.json({ success: true, version })
  }),

  http.delete(`${BASE}/drafts/:id`, ({ params }) => {
    const d = testDb.drafts.get(params.id as string)
    if (!d) return new HttpResponse(null, { status: 404 })
    if (d.userId !== testDb.currentUserId) return new HttpResponse(null, { status: 403 })
    testDb.drafts.delete(params.id as string)
    return HttpResponse.json({ success: true })
  }),

  // ── Unified Uploads ──────────────────────────
  http.put(`${BASE}/uploads/:key`, async ({ params, request }) => {
    const blob = await request.blob()
    const key = params.key as string
    testDb.images.set(key, blob)
    const uploadType = request.headers.get("x-upload-type") ?? "draft-image"
    const draftId = request.headers.get("x-draft-id") ?? ""
    const url = uploadType === "chat-image"
      ? `/api/uploads/${key}?type=chat-image`
      : `/api/uploads/${key}?type=draft-image&draftId=${draftId}`
    return HttpResponse.json({ success: true, url, contentType: blob.type, key })
  }),

  http.get(`${BASE}/uploads/:key`, ({ params }) => {
    const key = params.key as string
    const blob = testDb.images.get(key)
    if (!blob) return new HttpResponse(null, { status: 404 })
    return new HttpResponse(blob, {
      headers: { "x-filename": `image.${blob.type.split("/")[1] || "png"}` },
    })
  }),

  // ── Draft Snapshots ──────────────────────────
  http.post(`${BASE}/drafts/:draftId/snapshots`, async ({ params, request }) => {
    const snapshot = (await request.json()) as VersionSnapshot
    const key = `${params.draftId}/${snapshot.id}`
    testDb.snapshots.set(key, snapshot)
    return HttpResponse.json({ success: true, id: snapshot.id })
  }),

  http.get(`${BASE}/drafts/:draftId/snapshots`, ({ params }) => {
    const snapshots = Array.from(testDb.snapshots.values())
      .filter(s => s.draftId === params.draftId)
    return HttpResponse.json({ snapshots })
  }),

  http.delete(`${BASE}/drafts/:draftId/snapshots`, async ({ params, request }) => {
    const body = (await request.json()) as { id: string }
    const key = `${params.draftId}/${body.id}`
    testDb.snapshots.delete(key)
    return HttpResponse.json({ success: true })
  }),

  // ── Sessions ─────────────────────────────────
  http.post(`${BASE}/sessions/migrate`, async () => {
    return HttpResponse.json({ success: true, migratedCount: 0 })
  }),

  // ── Payments ─────────────────────────────────
  http.post(`${BASE}/payments/create-checkout`, async () => {
    return HttpResponse.json({ url: "https://checkout.stripe.com/test" })
  }),

  http.post(`${BASE}/payments/portal`, async () => {
    return HttpResponse.json({ url: "https://billing.stripe.com/test" })
  }),

  http.get(`${BASE}/payments/subscription`, () => {
    const subs = testDb.userSubscriptions(testDb.currentUserId)
    if (subs.length === 0) {
      return HttpResponse.json({ plan: "free", status: "inactive" })
    }
    return HttpResponse.json({ plan: subs[0].plan, status: subs[0].status })
  }),

  http.post(`${BASE}/payments/webhook`, async ({ request }) => {
    const payload = (await request.json()) as { type: string; data: { object: { id: string; metadata?: Record<string, string>; customer?: string; status?: string } } }
    const whId = payload.data.object.id
    if (testDb.idempotency.has(whId)) {
      return HttpResponse.json({ received: true })
    }
    testDb.idempotency.add(whId)
    const userId = payload.data.object.metadata?.userId || testDb.currentUserId
    if (payload.type === "subscription.active") {
      testDb.subscriptions.set(userId, { userId, status: "active", plan: "premium" })
      const user = testDb.users.get(userId)
      if (user) user.plan = "premium"
    } else if (payload.type === "subscription.cancelled") {
      const sub = testDb.subscriptions.get(userId)
      if (sub) {
        sub.status = "cancelled"
        sub.plan = "free"
      }
      const user = testDb.users.get(userId)
      if (user) user.plan = "free"
    }
    return HttpResponse.json({ received: true })
  }),

  // ── Exports ──────────────────────────────────
  http.get(`${BASE}/exports/download-check`, () => {
    return HttpResponse.json({ available: true, remaining: 5 })
  }),

  http.post(`${BASE}/exports/docx`, async () => {
    return new HttpResponse(new Blob(["mock-docx"]), {
      headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
    })
  }),

  // ── Templates ────────────────────────────────
  http.get(`${BASE}/templates`, () => {
    return HttpResponse.json({ templates: [] })
  }),
]
