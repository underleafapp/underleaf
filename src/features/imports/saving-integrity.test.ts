import { beforeEach, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ save: vi.fn(), local: vi.fn(), remove: vi.fn(), removeLocal: vi.fn(), upload: vi.fn() }))
vi.mock('@/editor/document/storage', () => ({ saveDocumentV2: mocks.save, saveLocalDocumentV2: mocks.local, deleteLocalDocumentV2: mocks.removeLocal }))
vi.mock('@/editor/document/repository', () => ({ deleteDrafts: mocks.remove }))
vi.mock('@/lib/asset-service', () => ({ assetService: { upload: mocks.upload } }))
vi.mock('@/lib/document-import', () => ({ importDocument: vi.fn() }))
vi.mock('@/lib/import-validation', () => ({ validateImportFile: vi.fn() }))
vi.mock('@/lib/image-compression', () => ({ assertImageDecodable: vi.fn() }))
import { commitImportReview } from '@/features/imports/import-pipeline'
import { importFileWithRegistry } from '@/features/imports/import-registry'

const item = { kind: 'paragraph' as const, page: 1, confidence: 'high' as const, text: 'text' }
const pipeline = () => ({ source: 'pdf' as const, file: new File(['pdf'], 'a.pdf'), review: { source: 'pdf' as const, file: new File(['pdf'], 'a.pdf'), result: { source: 'pdf' as const, title: 'audit', items: [item], totalPages: 1, pages: [{ number: 1, engine: 'text' as const }] }, warnings: [], stats: { itemCount: 1, pageCount: 1, nodeCount: 1, imageCount: 0, warningCount: 0 } } })
beforeEach(() => {
  mocks.save.mockReset().mockResolvedValue({ version: 1 }); mocks.local.mockReset().mockResolvedValue({ version: 1, filePath: '/Documents/a.underleaf' })
  mocks.remove.mockReset().mockResolvedValue(undefined); mocks.removeLocal.mockReset().mockResolvedValue(undefined)
  mocks.upload.mockReset().mockResolvedValue({ url: '/api/uploads/upload', key: 'upload', contentType: 'image/png' })
})

it('I01: failed import creation never deletes an existing draft', async () => {
  mocks.save.mockRejectedValue(new Error('409 conflict'))
  await expect(commitImportReview(pipeline(), [item], { desktop: false, draftId: 'existing' })).rejects.toThrow()
  expect(mocks.remove).not.toHaveBeenCalled()
})

it('I02: import returns its final acknowledged version', async () => {
  mocks.save.mockResolvedValueOnce({ version: 1 }).mockResolvedValueOnce({ version: 2 })
  const saved = await commitImportReview(pipeline(), [item], { desktop: false })
  expect(mocks.save).toHaveBeenCalledTimes(1); expect(saved.version).toBe(1)
})

it('I03: import materializes assets before its single durable commit', async () => {
  const image = { kind: 'image' as const, page: 1, confidence: 'high' as const, file: new File(['bytes'], 'a.png', { type: 'image/png' }), preview: 'blob:temporary' }
  let first: any
  mocks.save.mockImplementationOnce(async (document: any) => { first = JSON.parse(JSON.stringify(document)); return { version: 1 } })
  await commitImportReview(pipeline(), [image], { desktop: false })
  expect(first.content[0].url).toMatch(/^data:image\/png;base64,/); expect(first.content[0].file).toBeUndefined()
})

it('I04: standalone image import embeds bytes before creating the draft', async () => {
  mocks.upload.mockRejectedValue(new Error('Draft not found'))
  await importFileWithRegistry(new File(['bytes'], 'a.png', { type: 'image/png' }), { desktop: false })
  expect(mocks.upload).not.toHaveBeenCalled(); expect(mocks.save).toHaveBeenCalled()
})

it('I05: native image imports embed bytes without cloud ownership', async () => {
  const image = { kind: 'image' as const, page: 1, confidence: 'high' as const, file: new File(['bytes'], 'a.png', { type: 'image/png' }), preview: 'blob:temporary' }
  mocks.upload.mockRejectedValue(new Error('Draft not found'))
  await commitImportReview(pipeline(), [image], { desktop: true })
  expect(mocks.local).toHaveBeenCalledTimes(1)
  expect(mocks.upload).not.toHaveBeenCalled()
  expect(mocks.removeLocal).not.toHaveBeenCalled()
})

it('I06: native document imports embed source-owned assets', async () => {
  const document = { version: 2, schemaRevision: 2, id: 'source', title: 'audit', content: [{ id: 'p', type: 'img', url: '/api/uploads/source-asset', children: [{ text: '' }] }], publishing: {}, variables: [], createdAt: '2026-10-02T00:00:00Z', updatedAt: '2026-10-02T00:00:00Z' }
  const file = new File([], 'a.underleaf'); Object.defineProperty(file, 'text', { value: async () => JSON.stringify(document) })
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, blob: async () => new Blob(['bytes'], { type: 'image/png' }) })))
  await importFileWithRegistry(file, { desktop: false })
  expect(mocks.save.mock.calls[0][0].content[0].url).toMatch(/^data:image\/png;base64,/)
  expect(mocks.upload).not.toHaveBeenCalled()
})
