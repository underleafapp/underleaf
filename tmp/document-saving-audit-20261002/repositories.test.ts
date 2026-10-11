import { beforeEach, expect, it, vi } from 'vitest'
import { CloudDocumentRepository } from '@/editor/document/cloud-document-repository'
import { ElectronFileDocumentRepository } from '@/editor/document/electron-file-document-repository'
import { ElectronDocumentPathService } from '@/editor/document/electron-document-path'
import { CloudSnapshotRepository, ElectronSnapshotRepository } from '@/editor/document/snapshot-repository'
import { UNDERLEAF_DOCUMENT_SCHEMA, CONTENT_SCHEMA } from '@/editor/document/schema'
import { resolveDocumentConflict, createDocumentConflict } from '@/editor/document/document-conflict'
import { samePersistedDocument, computePersistedDocumentDigest } from '@/editor/document/persistence-semantics'
import { ApiError } from '@/lib/api-client'
import type { DraftApiClient } from '@/lib/draft-api-client'
import type { UnderleafDocument } from '@/editor/document/schema'

const doc = (id = 'A'): UnderleafDocument => ({ version: 2, schemaRevision: 2, id, title: 'audit', content: [{ id: 'p', type: 'p', children: [{ text: 'original' }] }], publishing: {}, variables: [], createdAt: '2026-10-02T00:00:00Z', updatedAt: '2026-10-02T00:00:00Z' })
const api = () => ({ load: vi.fn(), save: vi.fn().mockResolvedValue({ version: 2 }), list: vi.fn().mockResolvedValue({ drafts: [] }), loadSnapshots: vi.fn().mockResolvedValue({ snapshots: [] }), saveSnapshot: vi.fn().mockResolvedValue(undefined), deleteMany: vi.fn(), updateMetadata: vi.fn() }) satisfies DraftApiClient
const files = () => ({ read: vi.fn().mockResolvedValue('[]'), write: vi.fn().mockResolvedValue(undefined), list: vi.fn().mockResolvedValue([]), documentsDirectory: vi.fn().mockResolvedValue('/Documents'), delete: vi.fn() })
beforeEach(() => vi.restoreAllMocks())

it('R01: queued document is not detached for opaque node properties', async () => {
  const a = api(); let release!: (value: { version: number }) => void
  a.save.mockReturnValueOnce(new Promise((r) => { release = r }))
  const repository = new CloudDocumentRepository(undefined, a)
  const first = repository.save(doc()); await Promise.resolve(); await Promise.resolve()
  const d = doc(); const strokes = [{ id: 1, pen: 'pen', color: 'red', size: 1, opacity: 1, points: [[0, 0]] }]
  d.content = [{ id: 'drawing', type: 'drawing', strokes, children: [{ text: '' }] }]
  const second = repository.save(d)
  strokes[0].color = 'blue'
  release({ version: 2 }); await first; await second
  expect((a.save.mock.calls[1][1].content as any)[0].strokes[0].color).toBe('blue')
})

it('R02: cloud read accepts a different document identity', async () => {
  const a = api(); a.load.mockResolvedValue({ ...doc('B'), _version: 7 })
  const result = await new CloudDocumentRepository(undefined, a).load('A')
  expect(result).toMatchObject({ ok: true, document: { id: 'B' }, cloudVersion: 7 })
})

it('R03: remote reload uses a stale captured conflict without fetching latest', async () => {
  const a = api(); a.load.mockResolvedValue({ ...doc(), title: 'LATEST', _version: 3 })
  const result = await resolveDocumentConflict(new CloudDocumentRepository(undefined, a), createDocumentConflict({ local: doc(), remote: { ...doc(), title: 'STALE' }, remoteVersion: 2 }), { type: 'reload' })
  expect(result.document.title).toBe('STALE'); expect(a.load).not.toHaveBeenCalled()
})

it('R04: failed native sidecar read is silently replaced by one new snapshot', async () => {
  const f = files(); f.read.mockRejectedValue(new Error('EACCES'))
  const repo = new ElectronSnapshotRepository(f, new ElectronDocumentPathService(f))
  expect(await repo.load('/Documents/a.underleaf')).toEqual([])
  const id = await repo.save('/Documents/a.underleaf', doc(), { type: 'manual_save' })
  expect(id).toBeTruthy(); expect(JSON.parse(f.write.mock.calls[0][1])).toHaveLength(1)
})

it('R05: failed auto snapshot advances throttle and blocks immediate retry', async () => {
  const a = api(); a.saveSnapshot.mockRejectedValueOnce(new ApiError('503', 503))
  const repo = new CloudSnapshotRepository(a)
  expect(await repo.save('A', doc())).toBe('')
  expect(await repo.save('A', doc())).toBe('')
  expect(a.saveSnapshot).toHaveBeenCalledTimes(1)
})

it('R06: separate desktop repositories pick the same create path', async () => {
  const f = files()
  const results = await Promise.all([new ElectronFileDocumentRepository(f).save(doc('A')), new ElectronFileDocumentRepository(f).save(doc('B'))])
  expect(results[0].filePath).toBe(results[1].filePath)
  expect(f.write).toHaveBeenCalledTimes(2)
})

it('R07: separate sidecar repositories lose a concurrent snapshot', async () => {
  const f = files(); const p = new ElectronDocumentPathService(f)
  await Promise.all([new ElectronSnapshotRepository(f, p).save('/Documents/a.underleaf', doc(), { type: 'manual_save' }), new ElectronSnapshotRepository(f, p).save('/Documents/a.underleaf', { ...doc(), title: 'second' }, { type: 'manual_save' })])
  expect(f.write).toHaveBeenCalledTimes(2)
  expect(f.write.mock.calls.map((call) => JSON.parse(call[1]).length)).toEqual([1, 1])
})

it('R08: native deletion does not wait for an already queued save', async () => {
  const f = files(); let release!: () => void
  f.write.mockReturnValueOnce(new Promise<void>((r) => { release = r }))
  const repo = new ElectronFileDocumentRepository(f)
  const saving = repo.save(doc(), { filePath: '/Documents/a.underleaf' })
  await Promise.resolve(); await Promise.resolve()
  await repo.deleteMany(['/Documents/a.underleaf'])
  expect(f.delete).toHaveBeenCalled(); release(); await saving
})

it('R09: list network/HTTP failures are reported as an empty successful list', async () => {
  const a = api(); a.list.mockRejectedValue(new ApiError('network', 0))
  expect(await new CloudDocumentRepository(undefined, a).listMetas()).toEqual([])
})

it('R10: local schema accepts File handles and blob URLs that cannot survive JSON/reopen', () => {
  const d = doc(); d.content = [{ id: 'img', type: 'img', url: 'blob:https://underleaf.com/temporary', file: new File(['image bytes'], 'a.png', { type: 'image/png' }), children: [{ text: '' }] }]
  const parsed = UNDERLEAF_DOCUMENT_SCHEMA.parse(d)
  expect((JSON.parse(JSON.stringify(parsed)).content[0]).file).toEqual({})
  expect((parsed.content[0] as any).url).toMatch(/^blob:/)
})

it('R11: empty paragraph equality discards formatting, layout and identity differences', () => {
  const a = doc(); a.content = [{ id: 'a', type: 'p', align: 'left', children: [{ text: '' }] }]
  const b = doc(); b.content = [{ id: 'b', type: 'p', align: 'right', children: [{ text: '', bold: true }] }]
  expect(samePersistedDocument(a, b)).toBe(true)
})

it('R12: content digest collision suppresses different history content', () => {
  const withText = (text: string) => ({ title: 'audit', content: [{ id: 'p', type: 'p', children: [{ text }] }], variables: [], publishing: {} })
  expect(computePersistedDocumentDigest(withText('17iql9e/91991'))).toBe('58246104')
  expect(computePersistedDocumentDigest(withText('1dv3oez/93698'))).toBe('58246104')
})

it('R13: malformed table structure is accepted by canonical persistence validation', () => {
  expect(CONTENT_SCHEMA.safeParse([{ id: 't', type: 'table', children: [{ type: 'p', children: [{ text: 'not a row' }] }] }]).success).toBe(true)
})

it('R14: text/element hybrids and empty content pass the persistence schema', () => {
  expect(CONTENT_SCHEMA.safeParse([{ id: 'p', type: 'p', children: [{ text: 'leaf', type: 'p', children: [{ text: 'hidden child' }] }] }]).success).toBe(true)
  expect(CONTENT_SCHEMA.safeParse([]).success).toBe(true)
})

it('R15: wrong custom media property types pass persistence validation', () => {
  expect(CONTENT_SCHEMA.safeParse([{ id: 'img', type: 'img', url: { broken: true }, caption: 42, children: [{ text: '' }] }]).success).toBe(true)
})
