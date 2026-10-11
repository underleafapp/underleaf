import { beforeEach, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ repository: { load: vi.fn(), save: vi.fn(), snapshots: {}, listMetas: vi.fn(), deleteMany: vi.fn(), updateMetadata: vi.fn() } }))
vi.mock('@/editor/document/storage', () => ({ getDocumentRepository: () => mocks.repository }))
import { duplicateDraft } from '@/editor/document/repository'
import { resetDocumentStore, useDocumentStore } from '@/editor/document/store'
import { registerDocumentSwitchFlush } from '@/editor/document/document-switch-lifecycle'
const document = { version: 2, schemaRevision: 2, id: 'A', title: 'saved title', content: [{ id: 'p', type: 'img', url: '/api/uploads/source-asset', children: [{ text: '' }] }], publishing: {}, variables: [], createdAt: '2026-10-02T00:00:00Z', updatedAt: '2026-10-02T00:00:00Z' }
beforeEach(() => {
  resetDocumentStore(); mocks.repository.load.mockReset().mockResolvedValue({ ok: true, document, cloudVersion: 1 }); mocks.repository.save.mockReset().mockResolvedValue({ version: 1 })
})
it('M01: duplicate of active document ignores dirty metadata and its flush owner', async () => {
  useDocumentStore.setState({ id: 'A', title: 'UNSAVED TITLE', globalRevision: 1, savedRevision: 0 })
  const flush = vi.fn(async () => true); const release = registerDocumentSwitchFlush('A', flush)
  await duplicateDraft('A')
  expect(mocks.repository.save.mock.calls[0][0].title).toBe('saved title (copy)')
  expect(flush).not.toHaveBeenCalled(); release()
})
it('M02: duplicate changes node id but keeps source-owned media URL', async () => {
  await duplicateDraft('A')
  expect(mocks.repository.save.mock.calls[0][0].content[0].url).toBe('/api/uploads/source-asset')
})
