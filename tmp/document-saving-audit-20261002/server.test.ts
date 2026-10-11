// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest'
vi.mock('@/../functions/api/utils/rate-limit', () => ({ isRateLimitedWithBinding: vi.fn(async () => ({ limited: false })), isRateLimited: vi.fn(async () => ({ limited: false })) }))
vi.mock('@/../functions/api/utils/auth', () => ({ getContextSessionUser: vi.fn(async () => ({ user: { id: 'u' } })), getSessionUser: vi.fn(async () => ({ user: { id: 'u' } })), isAdminUser: vi.fn(() => true) }))
import { handleDraftPut, handleDraftGet } from '../../functions/api/drafts/[id]'
import { deleteDraftResources } from '../../functions/api/utils/drafts'
import { handleSnapshotSave } from '../../functions/api/drafts/[id]/snapshots/index'
import { onRequestPost as migrate } from '../../functions/api/admin/migrate-v2-content'
import { onRequestPost as cleanupVersions } from '../../functions/api/admin/cleanup-draft-versions'
import { onRequestPost as reindex } from '../../functions/api/admin/reindex-v2'
import { UNDERLEAF_DOCUMENT_SCHEMA } from '@/editor/document/schema'

const document = () => ({ version: 2, schemaRevision: 2, id: 'A', title: 'audit', content: [{ id: 'p', type: 'p', children: [{ text: 'original' }] }], publishing: {}, variables: [], createdAt: '2026-10-02T00:00:00Z', updatedAt: '2026-10-02T00:00:00Z' })
const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
const session = { user: { id: 'u' } } as any
const request = (payload: unknown) => new Request('https://example.com/api/drafts/A', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
function server(initial = true) {
  let row: any = initial ? { id: 'A', user_id: 'u', document_version: 2, version: 1, trashed_at: null, object_key: 'old' } : null
  const receipts = new Map<string, { request_hash: string; version: number }>()
  const objects = new Map<string, unknown>([['old', document()]])
  const beforePut = vi.fn()
  const db = { prepare: vi.fn((query: string) => ({ bind: (...args: any[]) => ({
    first: async () => {
      if (query.includes('SELECT request_hash')) return receipts.get(args[2]) ?? null
      if (query.startsWith('UPDATE drafts')) {
        if (!row || row.version !== args[6]) return null
        row.version += 1; row.object_key = args[3]; return { version: row.version }
      }
      if (query.startsWith('INSERT INTO drafts')) {
        if (row) return null
        row = { id: 'A', user_id: 'u', document_version: 2, version: 1, object_key: args[6], trashed_at: null }; return { version: 1 }
      }
      if (query.includes('AND object_key')) return row?.object_key === args[1] ? { id: 'A' } : null
      if (query.includes('FROM drafts')) return row
      return null
    },
    run: async () => { if (query.includes('INSERT OR IGNORE INTO draft_save_receipts') && !receipts.has(args[2])) receipts.set(args[2], { request_hash: args[3], version: args[4] }); return { meta: { changes: 1 } } },
    all: async () => ({ results: query.includes('FROM uploads') ? [] : row ? [row] : [] }),
  }) })), batch: vi.fn().mockResolvedValue([]) }
  const bucket = {
    put: vi.fn(async (key: string, value: string) => { objects.set(key, JSON.parse(value)); await beforePut() }),
    get: vi.fn(async (key: string) => objects.has(key) ? { json: async () => objects.get(key) } : null),
    delete: vi.fn(async (keys: string | string[]) => { for (const key of typeof keys === 'string' ? [keys] : keys) objects.delete(key) }),
    list: vi.fn(async () => ({ objects: [...objects.keys()].map((key) => ({ key })), truncated: false })),
  }
  const env = { DB: db, DATA_BUCKET: bucket } as any
  return { env, db, bucket, receipts, objects, beforePut, getRow: () => row, setRow: (next: any) => { row = next } }
}
beforeEach(() => vi.clearAllMocks())

it('S01: reusing mutation id with only a newer capture timestamp returns key-reuse conflict', async () => {
  const s = server(); const a = { ...document(), mutationId: 'mutation-a', clientVersion: 1 }
  expect((await handleDraftPut(request(a), s.env, 'A', session, logger as any)).status).toBe(200)
  const response = await handleDraftPut(request({ ...a, updatedAt: '2026-10-02T00:00:01Z' }), s.env, 'A', session, logger as any)
  expect(response.status).toBe(409); expect((await response.json()).code).toBe('IDEMPOTENCY_KEY_REUSE')
})

it('S02: the equivalent-document retry cannot change clientVersion under the same mutation id', async () => {
  const s = server(); const a = { ...document(), mutationId: 'mutation-a', clientVersion: 1 }
  await handleDraftPut(request(a), s.env, 'A', session, logger as any)
  const response = await handleDraftPut(request({ ...a, clientVersion: 2 }), s.env, 'A', session, logger as any)
  expect(response.status).toBe(409); expect((await response.json()).code).toBe('IDEMPOTENCY_KEY_REUSE')
})

it('S03: editor-valid 501 top-level paragraphs cannot be saved', async () => {
  const s = server(); const d = { ...document(), content: Array.from({ length: 501 }, (_, i) => ({ id: `p${i}`, type: 'p', children: [{ text: '' }] })) }
  expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse(d).success).toBe(true)
  expect((await handleDraftPut(request({ ...d, mutationId: 'mutation-a', clientVersion: 1 }), s.env, 'A', session, logger as any)).status).toBe(400)
})

it('S04: editor-valid 256001 byte paragraph cannot be saved', async () => {
  const s = server(); const d = { ...document(), content: [{ id: 'p', type: 'p', children: [{ text: 'x'.repeat(256001) }] }] }
  expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse(d).success).toBe(true)
  expect((await handleDraftPut(request({ ...d, mutationId: 'mutation-a', clientVersion: 1 }), s.env, 'A', session, logger as any)).status).toBe(400)
})

it('S05: a trash operation during R2 PUT does not stop the final save CAS', async () => {
  const s = server(); s.beforePut.mockImplementation(() => { s.getRow().trashed_at = Date.now() })
  const response = await handleDraftPut(request({ ...document(), mutationId: 'mutation-a', clientVersion: 1 }), s.env, 'A', session, logger as any)
  expect(response.status).toBe(200)
  expect(s.db.prepare.mock.calls.find(([query]) => query.startsWith('UPDATE drafts'))![0]).not.toContain('trashed_at IS NULL')
})

it('S06: failed D1 delete leaves an existing index pointing at deleted R2 content', async () => {
  const s = server(); s.db.batch.mockRejectedValue(new Error('D1 unavailable'))
  await expect(deleteDraftResources(s.db as any, s.bucket as any, ['A'], 'u', 'u')).rejects.toThrow()
  expect(s.getRow()).not.toBeNull(); expect(s.objects.size).toBe(0)
  expect((await handleDraftGet(new Request('https://example.com/api/drafts/A'), s.env, 'A', session, logger as any)).status).toBe(404)
})

it('S07: missing draft accepts a stale update clientVersion and recreates the deleted id', async () => {
  const s = server(false)
  expect((await handleDraftPut(request({ ...document(), mutationId: 'mutation-a', clientVersion: 99 }), s.env, 'A', session, logger as any)).status).toBe(200)
  expect(s.getRow().version).toBe(1)
})

it('S08: cloud GET returns a valid object under the wrong indexed identity', async () => {
  const s = server(); s.objects.set('old', { ...document(), id: 'B' })
  const response = await handleDraftGet(new Request('https://example.com/api/drafts/A'), s.env, 'A', session, logger as any)
  expect(response.status).toBe(200); expect((await response.json()).id).toBe('B')
})

it('S09: snapshot timestamps are reduced to seconds and retries upsert content', async () => {
  const s = server()
  const response = await handleSnapshotSave(request({ id: 'snap', data: document(), timestamp: 1234567890123 }), s.env, 'A', session, logger as any)
  expect(response.status).toBe(200)
  const sql = s.db.prepare.mock.calls.find(([query]) => query.includes('INSERT INTO version_snapshots'))![0]
  expect(sql).toContain('ON CONFLICT (user_id, id) DO UPDATE SET')
  expect(sql).toContain('data = excluded.data')
})

it('S10: concurrent migration loser deletes the winner live object', async () => {
  const target = 'drafts/u/A/versions/schema2-1.json'
  const s = server(); s.bucket.get.mockResolvedValue({ json: async () => ({ ...document(), schemaRevision: 1 }) } as any)
  s.db.prepare.mockImplementation((query: string) => ({ bind: () => ({ all: async () => ({ results: [{ id: 'A', user_id: 'u', version: 1, object_key: 'old' }] }), first: async () => { s.getRow().object_key = target; return null } }) }) as any)
  await migrate({ request: request({}), env: s.env, data: { logger } } as any)
  expect(s.getRow().object_key).toBe(target); expect(s.bucket.delete).toHaveBeenCalledWith(target)
})

it('S11: cleanup retains a captured pointer, then deletes the new live pointer', async () => {
  const s = server(); const newKey = 'drafts/u/A/versions/new.json'
  s.db.prepare.mockImplementation(() => ({ bind: () => ({ first: async () => ({ user_id: 'u', object_key: 'old' }) }) }) as any)
  s.bucket.list.mockImplementation(async () => { s.getRow().object_key = newKey; return { objects: [{ key: newKey, uploaded: new Date(0) }], truncated: false } as any })
  await cleanupVersions({ request: request({ draftId: 'A' }), env: s.env, data: { logger } } as any)
  expect(s.bucket.delete).toHaveBeenCalledWith([newKey]); expect(s.getRow().object_key).toBe(newKey)
})

it('S12: reindex validates a migrated copy but points GET at the unmigrated object', async () => {
  const s = server(false); const key = 'drafts/u/A/draft.json'
  s.objects.set(key, { ...document(), schemaRevision: 1 })
  s.bucket.list.mockResolvedValue({ objects: [{ key, uploaded: new Date() }], truncated: false } as any)
  const insert: any[] = []
  s.db.prepare.mockImplementation((query: string) => ({ bind: (...args: any[]) => ({ first: async () => null, run: async () => { if (query.startsWith('INSERT INTO drafts')) insert.push(args) } }) }) as any)
  const response = await reindex({ request: request({}), env: s.env, data: { logger } } as any)
  expect(response.status).toBe(200); expect(insert).toHaveLength(1)
  expect((s.objects.get(key) as any).schemaRevision).toBe(1)
  expect(s.bucket.put).not.toHaveBeenCalled()
})

it('S13: individually valid nodes can exceed the aggregate draft body limit', async () => {
  const s = server(); const d = { ...document(), content: Array.from({ length: 90 }, (_, i) => ({ id: `p${i}`, type: 'p', children: [{ text: 'x'.repeat(240000) }] })) }
  expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse(d).success).toBe(true)
  expect((await handleDraftPut(request({ ...d, mutationId: 'mutation-a', clientVersion: 1 }), s.env, 'A', session, logger as any)).status).toBe(413)
})

it('S14: a valid savable draft can be too large for its recovery snapshot', async () => {
  const s = server(); const d = { ...document(), content: Array.from({ length: 10 }, (_, i) => ({ id: `p${i}`, type: 'p', children: [{ text: 'x'.repeat(220000) }] })) }
  expect((await handleDraftPut(request({ ...d, mutationId: 'mutation-a', clientVersion: 1 }), s.env, 'A', session, logger as any)).status).toBe(200)
  expect((await handleSnapshotSave(request({ id: 'snapshot', data: d }), s.env, 'A', session, logger as any)).status).toBe(413)
})

it('S15: corrupt V2 payloads are mislabeled as unsupported legacy format', async () => {
  const s = server(); s.objects.set('old', { ...document(), content: 'corrupt' })
  const response = await handleDraftGet(new Request('https://example.com/api/drafts/A'), s.env, 'A', session, logger as any)
  expect(response.status).toBe(415); expect((await response.json()).code).toBe('UNSUPPORTED_LEGACY_FORMAT')
})

it('S16: document commit and receipt are separate, allowing changed key reuse before receipt arrives', async () => {
  const s = server(); let unblockReceipt!: () => void; let receiptStarted!: () => void
  const started = new Promise<void>((r) => { receiptStarted = r })
  const prepare = s.db.prepare.getMockImplementation()!
  s.db.prepare.mockImplementation((query: string) => {
    const statement = prepare(query)
    if (!query.includes('INSERT OR IGNORE INTO draft_save_receipts')) return statement
    return { bind: (...args: any[]) => {
      const bound = statement.bind(...args)
      return { ...bound, run: async () => {
        if (args[4] === 2) { receiptStarted(); await new Promise<void>((r) => { unblockReceipt = r }) }
        return bound.run()
      } }
    } }
  })
  const first = handleDraftPut(request({ ...document(), mutationId: 'mutation-a', clientVersion: 1 }), s.env, 'A', session, logger as any)
  await started
  const second = await handleDraftPut(request({ ...document(), title: 'different payload', mutationId: 'mutation-a', clientVersion: 2 }), s.env, 'A', session, logger as any)
  expect(second.status).toBe(200)
  unblockReceipt(); expect((await first).status).toBe(200)
  expect(s.getRow().version).toBe(3)
})
