import { beforeEach, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ repository: { load: vi.fn(), save: vi.fn(), snapshots: {}, listMetas: vi.fn(), deleteMany: vi.fn(), updateMetadata: vi.fn() } }))
vi.mock('@/editor/document/storage', () => ({ getDocumentRepository: () => mocks.repository }))
import { duplicateDraft } from '@/editor/document/repository'
import { resetDocumentStore, useDocumentStore } from '@/editor/document/store'
import { registerDocumentSwitchFlush } from '@/editor/document/document-switch-lifecycle'
const document = { version: 2, schemaRevision: 2, id: 'A', title: 'saved title', content: [{ id: 'p', type: 'img', url: '/api/uploads/source-asset', children: [{ text: '' }] }], publishing: {}, variables: [], createdAt: '2026-10-02T00:00:00Z', updatedAt: '2026-10-02T00:00:00Z' }
beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, blob: async () => new Blob(['bytes'], { type: 'image/png' }) })))
  resetDocumentStore(); mocks.repository.load.mockReset().mockResolvedValue({ ok: true, document, cloudVersion: 1 }); mocks.repository.save.mockReset().mockResolvedValue({ version: 1 })
})
it('M01: active duplication flushes and captures the live owner', async () => {
  useDocumentStore.setState({ id: 'A', title: 'UNSAVED TITLE', globalRevision: 1, savedRevision: 0 })
  const flush = vi.fn(async () => true); const release = registerDocumentSwitchFlush('A', flush, () => ({ ...document, version: 2 as const, schemaRevision: 2 as const, title: 'UNSAVED TITLE' }))
  await duplicateDraft('A')
  expect(mocks.repository.save.mock.calls[0][0].title).toBe('UNSAVED TITLE (copy)')
  expect(flush).toHaveBeenCalled(); release()
})
it('M02: copies embed source-owned assets independently', async () => {
  await duplicateDraft('A')
  expect(mocks.repository.save.mock.calls[0][0].content[0].url).toMatch(/^data:image\/png;base64,/)
})

it('a failed active flush aborts duplication before reading or creating a copy', async () => {
  useDocumentStore.setState({ id: 'A', globalRevision: 1, savedRevision: 0 })
  const release = registerDocumentSwitchFlush('A', async () => false)
  await expect(duplicateDraft('A')).rejects.toThrow('before duplicating')
  expect(mocks.repository.load).not.toHaveBeenCalled()
  expect(mocks.repository.save).not.toHaveBeenCalled()
  release()
})
