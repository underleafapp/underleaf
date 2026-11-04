import { beforeEach, expect, it, vi } from 'vitest'
import { CloudDocumentRepository } from '@/editor/document/cloud-document-repository'
import { CloudSnapshotRepository } from '@/editor/document/snapshot-repository'
import { UNDERLEAF_DOCUMENT_SCHEMA, CONTENT_SCHEMA } from '@/editor/document/schema'
import { resolveDocumentConflict, createDocumentConflict } from '@/editor/document/document-conflict'
import { samePersistedDocument, computePersistedDocumentDigest } from '@/editor/document/persistence-semantics'
import { ApiError } from '@/lib/api-client'
import type { DraftApiClient } from '@/lib/draft-api-client'
import type { UnderleafDocument } from '@/editor/document/schema'

const doc = (id = 'A'): UnderleafDocument => ({ version: 2, schemaRevision: 2, id, title: 'audit', content: [{ id: 'p', type: 'p', children: [{ text: 'original' }] }], publishing: {}, variables: [], createdAt: '2026-10-02T00:00:00Z', updatedAt: '2026-10-02T00:00:00Z' })
const api = () => ({ load: vi.fn(), save: vi.fn().mockResolvedValue({ version: 2 }), list: vi.fn().mockResolvedValue({ drafts: [] }), loadSnapshots: vi.fn().mockResolvedValue({ snapshots: [] }), saveSnapshot: vi.fn().mockResolvedValue(undefined), deleteMany: vi.fn(), updateMetadata: vi.fn() }) satisfies DraftApiClient
beforeEach(() => vi.restoreAllMocks())

it('R01: queued saves detach opaque node properties', async () => {
  const a = api(); let release!: (value: { version: number }) => void
  a.save.mockReturnValueOnce(new Promise((r) => { release = r }))
  const repository = new CloudDocumentRepository(undefined, a)
  const first = repository.save(doc()); await Promise.resolve(); await Promise.resolve()
  const d = doc(); const strokes = [{ id: 1, pen: 'pen', color: 'red', size: 1, opacity: 1, points: [[0, 0]] }]
  d.content = [{ id: 'drawing', type: 'drawing', strokes, children: [{ text: '' }] }]
  const second = repository.save(d)
  strokes[0].color = 'blue'
  release({ version: 2 }); await first; await second
  expect((a.save.mock.calls[1][1].content as any)[0].strokes[0].color).toBe('red')
})

it('R02: cloud reads reject a different document identity', async () => {
  const a = api(); a.load.mockResolvedValue({ ...doc('B'), _version: 7 })
  const result = await new CloudDocumentRepository(undefined, a).load('A')
  expect(result).toEqual({ ok: false, reason: 'invalid' })
})

it('R03: a displayed conflict snapshot remains available for reload', async () => {
  const a = api(); a.load.mockResolvedValue({ ...doc(), title: 'LATEST', _version: 3 })
  const result = await resolveDocumentConflict(new CloudDocumentRepository(undefined, a), createDocumentConflict({ local: doc(), remote: { ...doc(), title: 'STALE' }, remoteVersion: 2 }), { type: 'reload' })
  expect(result.document.title).toBe('STALE'); expect(a.load).not.toHaveBeenCalled()
})

it('R05: failed automatic snapshots allow immediate retry', async () => {
  const a = api(); a.saveSnapshot.mockRejectedValueOnce(new ApiError('503', 503))
  const repo = new CloudSnapshotRepository(a)
  expect(await repo.save('A', doc())).toBe('')
  expect(await repo.save('A', doc())).not.toBe('')
  expect(a.saveSnapshot).toHaveBeenCalledTimes(2)
})

it('R09: cloud listing failures propagate', async () => {
  const a = api(); a.list.mockRejectedValue(new ApiError('network', 0))
  await expect(new CloudDocumentRepository(undefined, a).listMetas()).rejects.toThrow('network')
})

it('R10: persistence rejects transient files and blob URLs', () => {
  const d = doc(); d.content = [{ id: 'img', type: 'img', url: 'blob:https://underleaf.com/temporary', file: new File(['image bytes'], 'a.png', { type: 'image/png' }), children: [{ text: '' }] }]
  expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse(d).success).toBe(false)
})

it('R11: empty paragraph equality preserves formatting and layout differences', () => {
  const a = doc(); a.content = [{ id: 'a', type: 'p', align: 'left', children: [{ text: '' }] }]
  const b = doc(); b.content = [{ id: 'b', type: 'p', align: 'right', children: [{ text: '', bold: true }] }]
  expect(samePersistedDocument(a, b)).toBe(false)
})

it('R12: fixture proves why history cannot rely on a 32-bit digest', () => {
  const withText = (text: string) => ({ title: 'audit', content: [{ id: 'p', type: 'p', children: [{ text }] }], variables: [], publishing: {} })
  expect(computePersistedDocumentDigest(withText('17iql9e/91991'))).toBe('58246104')
  expect(computePersistedDocumentDigest(withText('1dv3oez/93698'))).toBe('58246104')
})

it('R13: canonical persistence rejects malformed tables', () => {
  expect(CONTENT_SCHEMA.safeParse([{ id: 't', type: 'table', children: [{ type: 'p', children: [{ text: 'not a row' }] }] }]).success).toBe(false)
})

it('R14: text and element hybrids are rejected while empty content is supported', () => {
  expect(CONTENT_SCHEMA.safeParse([{ id: 'p', type: 'p', children: [{ text: 'leaf', type: 'p', children: [{ text: 'hidden child' }] }] }]).success).toBe(false)
  expect(CONTENT_SCHEMA.safeParse([]).success).toBe(true)
})

it('R15: persistence rejects invalid media field types', () => {
  expect(CONTENT_SCHEMA.safeParse([{ id: 'img', type: 'img', url: { broken: true }, caption: 42, children: [{ text: '' }] }]).success).toBe(false)
})

it('opaque JSON rejects lossy array values and malformed captions', () => {
  expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse({ ...doc(), publishing: { opaque: [undefined] } }).success).toBe(false)
  expect(CONTENT_SCHEMA.safeParse([{ id: 'img', type: 'img', url: 'data:image/png;base64,a', caption: [42], children: [{ text: '' }] }]).success).toBe(false)
})
