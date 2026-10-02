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
const files = () => {
  const data = new Map<string, string>()
  return {
    read: vi.fn(async (key: string) => { if (!data.has(key)) throw new Error('ENOENT'); return data.get(key)! }),
    write: vi.fn(async (key: string, value: string, options?: { exclusive?: boolean; expectedContent?: string }) => {
      if (options?.exclusive && data.has(key)) throw new Error('EEXIST')
      if (options?.expectedContent !== undefined && data.get(key) !== options.expectedContent) throw new Error('LOCAL_VERSION_CONFLICT')
      data.set(key, value)
    }),
    list: vi.fn(async () => [...data.keys()].filter(key => key.endsWith('.underleaf'))),
    documentsDirectory: vi.fn(async () => '/Documents'), delete: vi.fn(async (key: string) => { data.delete(key) }),
  }
}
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

it('R04: unreadable native history is preserved without replacement', async () => {
  const f = files(); f.read.mockRejectedValue(new Error('EACCES'))
  const repo = new ElectronSnapshotRepository(f, new ElectronDocumentPathService(f))
  await expect(repo.load('/Documents/a.underleaf')).rejects.toThrow('EACCES')
  const id = await repo.save('/Documents/a.underleaf', doc(), { type: 'manual_save' })
  expect(id).toBe(''); expect(f.write).not.toHaveBeenCalled()
})

it('R05: failed automatic snapshots allow immediate retry', async () => {
  const a = api(); a.saveSnapshot.mockRejectedValueOnce(new ApiError('503', 503))
  const repo = new CloudSnapshotRepository(a)
  expect(await repo.save('A', doc())).toBe('')
  expect(await repo.save('A', doc())).not.toBe('')
  expect(a.saveSnapshot).toHaveBeenCalledTimes(2)
})

it('R06: separate native repositories create distinct paths', async () => {
  const f = files()
  const results = await Promise.all([new ElectronFileDocumentRepository(f).save(doc('A')), new ElectronFileDocumentRepository(f).save(doc('B'))])
  expect(results[0].filePath).not.toBe(results[1].filePath)
  expect(f.write).toHaveBeenCalledTimes(2)
})

it('R07: concurrent native history writes retain both snapshots', async () => {
  const f = files(); const p = new ElectronDocumentPathService(f)
  await Promise.all([new ElectronSnapshotRepository(f, p).save('/Documents/a.underleaf', doc(), { type: 'manual_save' }), new ElectronSnapshotRepository(f, p).save('/Documents/a.underleaf', { ...doc(), title: 'second' }, { type: 'manual_save' })])
  expect(JSON.parse(await f.read('/Documents/a.underleaf.versions'))).toHaveLength(2)
})

it('R08: native deletion waits for queued saves', async () => {
  const f = files(); let release!: () => void
  f.write.mockReturnValueOnce(new Promise<void>((r) => { release = r }))
  const repo = new ElectronFileDocumentRepository(f)
  const saving = repo.save(doc(), { filePath: '/Documents/a.underleaf' })
  await Promise.resolve(); await Promise.resolve()
  const deleting = repo.deleteMany(['/Documents/a.underleaf'])
  expect(f.delete).not.toHaveBeenCalled(); release(); await saving; await deleting
  expect(f.delete).toHaveBeenCalled()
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

it('native listing does not acknowledge an external writer for an open document', async () => {
  const f = files(); const path = '/Documents/a.underleaf'
  await f.write(path, JSON.stringify(doc()))
  const repo = new ElectronFileDocumentRepository(f)
  expect((await repo.load(path)).ok).toBe(true)
  const external = JSON.stringify({ ...doc(), title: 'external' })
  await f.write(path, external)
  await repo.listMetas()
  await expect(repo.save({ ...doc(), title: 'local' }, { filePath: path })).rejects.toMatchObject({ status: 409 })
  expect(await f.read(path)).toBe(external)
})

it('opaque JSON rejects lossy array values and malformed captions', () => {
  expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse({ ...doc(), publishing: { opaque: [undefined] } }).success).toBe(false)
  expect(CONTENT_SCHEMA.safeParse([{ id: 'img', type: 'img', url: 'data:image/png;base64,a', caption: [42], children: [{ text: '' }] }]).success).toBe(false)
})

it('native reload and overwrite retain the file identity alongside its document UUID', async () => {
  const repository = { load: vi.fn().mockResolvedValue({ ok: true, document: doc(), cloudVersion: 1 }), save: vi.fn().mockResolvedValue({ version: 1, filePath: '/Documents/a.underleaf' }) }
  const conflict = createDocumentConflict({ local: doc(), filePath: '/Documents/a.underleaf', remoteFileContent: 'chosen external version' })
  await resolveDocumentConflict(repository as never, conflict, { type: 'reload' })
  expect(repository.load).toHaveBeenCalledWith('/Documents/a.underleaf')
  await resolveDocumentConflict(repository as never, conflict, { type: 'overwrite-if-current', expectedVersion: 1 })
  expect(repository.save.mock.calls[0][1]).toMatchObject({ filePath: '/Documents/a.underleaf', expectedContent: 'chosen external version' })
})

it('inspecting a native conflict does not authorize later edits to overwrite that writer', async () => {
  const f = files(); const path = '/Documents/a.underleaf'
  await f.write(path, JSON.stringify(doc()))
  const repo = new ElectronFileDocumentRepository(f)
  await repo.load(path)
  const external = JSON.stringify({ ...doc(), title: 'external' })
  await f.write(path, external)
  const inspected = await repo.load(path, { observe: false })
  expect(inspected).toMatchObject({ ok: true, fileContent: external })
  await expect(repo.save({ ...doc(), title: 'local' }, { filePath: path })).rejects.toMatchObject({ status: 409 })
  const conflict = createDocumentConflict({ local: doc(), filePath: path, remoteFileContent: external, remoteVersion: 1 })
  await resolveDocumentConflict(repo, conflict, { type: 'overwrite-if-current', expectedVersion: 1 })
  expect(JSON.parse(await f.read(path)).title).toBe('audit')
})
