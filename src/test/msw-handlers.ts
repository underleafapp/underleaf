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
  folderId?: string | null
}

interface FolderDbRow {
  id: string
  name: string
  parentId: string | null
  color: string | null
  icon: string | null
  createdAt: number
  updatedAt: number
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
  folders = new Map<string, FolderDbRow>()
  snapshots = new Map<string, VersionSnapshot>()
  sessions = new Map<string, ChatSessionRow>()
  images = new Map<string, Blob>()
  users = new Map<string, { id: string; email: string; name: string | null; plan: string }>()
  idempotency = new Set<string>()
  subscriptions = new Map<string, { userId: string; status: string; plan: string; id?: string; dodoSubscriptionId?: string; currentPeriodStart?: number; currentPeriodEnd?: number; createdAt?: number }>()
  currentUserId = "test-user-id"

  reset() {
    this.drafts.clear()
    this.folders.clear()
    this.snapshots.clear()
    this.sessions.clear()
    this.images.clear()
    this.users.clear()
    this.idempotency.clear()
    this.subscriptions.clear()
    this.currentUserId = "test-user-id"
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
      return HttpResponse.json({ user })
    }
    return HttpResponse.json({ user: null })
  }),

  http.post(`${BASE}/auth/signout`, () => {
    testDb.currentUserId = "anonymous-" + nextId()
    return HttpResponse.json({ success: true })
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

  http.post(`${BASE}/drafts/move`, async ({ request }) => {
    const body = (await request.json()) as { draftIds: string[]; folderId: string | null }
    for (const draftId of body.draftIds || []) {
      const d = testDb.drafts.get(draftId)
      if (d && d.userId === testDb.currentUserId) {
        d.folderId = body.folderId
      }
    }
    return HttpResponse.json({ success: true, moved: body.draftIds?.length ?? 0, folderId: body.folderId })
  }),

  // ── Folders ──────────────────────────────────
  http.get(`${BASE}/folders`, () => {
    const folders = Array.from(testDb.folders.values())
      .filter(f => f.userId === testDb.currentUserId)
      .map(f => {
        const docCount = Array.from(testDb.drafts.values()).filter(d => d.userId === testDb.currentUserId && d.folderId === f.id).length
        return {
          id: f.id,
          name: f.name,
          parentId: f.parentId,
          color: f.color,
          icon: f.icon,
          createdAt: f.createdAt,
          updatedAt: f.updatedAt,
          docCount,
        }
      })
      .sort((a, b) => a.name.localeCompare(b.name))
    return HttpResponse.json({ folders })
  }),

  http.post(`${BASE}/folders`, async ({ request }) => {
    const body = (await request.json()) as { name: string; parentId?: string | null; color?: string | null; icon?: string | null }
    const id = nextId()
    const now = Date.now()
    const folder: FolderDbRow = {
      id,
      name: body.name,
      parentId: body.parentId ?? null,
      color: body.color ?? null,
      icon: body.icon ?? null,
      createdAt: now,
      updatedAt: now,
      userId: testDb.currentUserId,
    }
    testDb.folders.set(id, folder)
    return HttpResponse.json({ folder: { ...folder, docCount: 0 } }, { status: 201 })
  }),

  http.get(`${BASE}/folders/:id`, ({ params }) => {
    const f = testDb.folders.get(params.id as string)
    if (!f) return new HttpResponse(null, { status: 404 })
    if (f.userId !== testDb.currentUserId) return new HttpResponse(null, { status: 403 })
    const drafts = Array.from(testDb.drafts.values())
      .filter(d => d.userId === testDb.currentUserId && d.folderId === f.id)
      .map(d => ({ id: d.id, title: d.title, updatedAt: d.updatedAt, blockCount: (d.blocks as unknown[]).length, version: d.version, folderId: d.folderId }))
    const subfolders = Array.from(testDb.folders.values())
      .filter(sf => sf.userId === testDb.currentUserId && sf.parentId === f.id)
    return HttpResponse.json({
      folder: { ...f, docCount: drafts.length },
      drafts,
      subfolders,
    })
  }),

  http.put(`${BASE}/folders/:id`, async ({ params, request }) => {
    const body = (await request.json()) as { name?: string; parentId?: string | null; color?: string | null; icon?: string | null }
    const f = testDb.folders.get(params.id as string)
    if (!f) return new HttpResponse(null, { status: 404 })
    if (f.userId !== testDb.currentUserId) return new HttpResponse(null, { status: 403 })

    if (body.name !== undefined) f.name = body.name
    if (body.parentId !== undefined) f.parentId = body.parentId
    if (body.color !== undefined) f.color = body.color
    if (body.icon !== undefined) f.icon = body.icon
    f.updatedAt = Date.now()

    return HttpResponse.json({ folder: f })
  }),

  http.delete(`${BASE}/folders/:id`, ({ params }) => {
    const f = testDb.folders.get(params.id as string)
    if (!f) return new HttpResponse(null, { status: 404 })
    if (f.userId !== testDb.currentUserId) return new HttpResponse(null, { status: 403 })
    testDb.folders.delete(params.id as string)
    // Move drafts in folder to parent
    for (const d of testDb.drafts.values()) {
      if (d.userId === testDb.currentUserId && d.folderId === params.id) {
        d.folderId = f.parentId
      }
    }
    return HttpResponse.json({ success: true })
  }),

  // ── Unified Uploads ──────────────────────────
  http.put(`${BASE}/uploads/:key`, async ({ request }) => {
    const blob = await request.blob()
    const serverKey = `upload-${nextId()}`
    testDb.images.set(serverKey, blob)
    return HttpResponse.json({ success: true, url: `/api/uploads/${serverKey}`, contentType: blob.type, key: serverKey })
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
    return HttpResponse.json({ checkout_url: "https://dodopayments.com/session/cks_test", session_id: "cks_test" })
  }),

  http.post(`${BASE}/payments/portal`, async () => {
    return HttpResponse.json({ portal_url: "https://dodopayments.com/session/cps_test" })
  }),

  http.get(`${BASE}/payments/subscription`, () => {
    const subs = testDb.userSubscriptions(testDb.currentUserId)
    if (subs.length === 0) {
      return HttpResponse.json({ subscription: null })
    }
    const s = subs[0]
    return HttpResponse.json({
      subscription: {
        id: s.id ?? `sub-${s.userId}`,
        dodoSubscriptionId: s.dodoSubscriptionId ?? `dodo-${s.userId}`,
        status: s.status,
        plan: s.plan,
        currentPeriodStart: s.currentPeriodStart ?? Date.now(),
        currentPeriodEnd: s.currentPeriodEnd ?? Date.now() + 2592000,
        createdAt: s.createdAt ?? Date.now(),
      },
    })
  }),

  http.post(`${BASE}/payments/webhook`, async ({ request }) => {
    const payload = (await request.json()) as {
      type: string
      data: { subscription_id: string; metadata?: Record<string, string>; status?: string }
    }
    const whId = request.headers.get("webhook-id") || payload.data.subscription_id
    if (whId) {
      if (testDb.idempotency.has(whId)) {
        return HttpResponse.json({ received: true })
      }
      testDb.idempotency.add(whId)
    }
    const userId = payload.data.metadata?.user_id || testDb.currentUserId

    let status: string | null = null
    if (payload.type === "subscription.updated" || payload.type === "subscription.plan_changed") {
      status = payload.data.status ?? null
    } else if (payload.type === "subscription.active" || payload.type === "subscription.renewed") {
      status = "active"
    } else if (payload.type === "subscription.cancelled" || payload.type === "subscription.expired") {
      status = "cancelled"
    } else if (payload.type === "subscription.failed") {
      status = "failed"
    }

    if (status === "active") {
      testDb.subscriptions.set(userId, { userId, status: "active", plan: "premium" })
      const user = testDb.users.get(userId)
      if (user) user.plan = "premium"
    } else if (status && status !== "pending" && status !== "on_hold") {
      const sub = testDb.subscriptions.get(userId)
      if (sub) {
        sub.status = status
        sub.plan = "free"
      }
      const user = testDb.users.get(userId)
      if (user) user.plan = "free"
    }
    return HttpResponse.json({ received: true })
  }),

  // ── Exports ──────────────────────────────────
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
