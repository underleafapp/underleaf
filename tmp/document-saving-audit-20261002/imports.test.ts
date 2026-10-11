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

it('I01: failed first commit to a colliding existing draft id deletes the existing draft', async () => {
  mocks.save.mockRejectedValue(new Error('409 conflict'))
  await expect(commitImportReview(pipeline(), [item], { desktop: false, draftId: 'existing' })).rejects.toThrow()
  expect(mocks.remove).toHaveBeenCalledWith(['existing'])
})

it('I02: commit returns the first save version after a second acknowledged save', async () => {
  mocks.save.mockResolvedValueOnce({ version: 1 }).mockResolvedValueOnce({ version: 2 })
  const saved = await commitImportReview(pipeline(), [item], { desktop: false })
  expect(mocks.save).toHaveBeenCalledTimes(2); expect(saved.version).toBe(1)
})

it('I03: first commit persists blob URL/File before materialization', async () => {
  const image = { kind: 'image' as const, page: 1, confidence: 'high' as const, file: new File(['bytes'], 'a.png', { type: 'image/png' }), preview: 'blob:temporary' }
  let first: any
  mocks.save.mockImplementationOnce(async (document: any) => { first = JSON.parse(JSON.stringify(document)); return { version: 1 } })
  await commitImportReview(pipeline(), [image], { desktop: false })
  expect(first.content[0].url).toBe('blob:temporary'); expect(first.content[0].file).toEqual({})
})

it('I04: standalone image import tries draft-owned upload before creating draft', async () => {
  mocks.upload.mockRejectedValue(new Error('Draft not found'))
  await expect(importFileWithRegistry(new File(['bytes'], 'a.png', { type: 'image/png' }), { desktop: false })).rejects.toThrow('Draft not found')
  expect(mocks.upload).toHaveBeenCalled(); expect(mocks.save).not.toHaveBeenCalled()
})

it('I05: desktop image imports still call cloud draft-owned uploads', async () => {
  const image = { kind: 'image' as const, page: 1, confidence: 'high' as const, file: new File(['bytes'], 'a.png', { type: 'image/png' }), preview: 'blob:temporary' }
  mocks.upload.mockRejectedValue(new Error('Draft not found'))
  await expect(commitImportReview(pipeline(), [image], { desktop: true })).rejects.toThrow('Draft not found')
  expect(mocks.local).toHaveBeenCalledTimes(1)
  expect(mocks.upload.mock.calls[0][2].type).toBe('draft-image')
  expect(mocks.removeLocal).toHaveBeenCalledWith('/Documents/a.underleaf')
})

it('I06: native document import retains source upload URLs without ownership transfer', async () => {
  const document = { version: 2, schemaRevision: 2, id: 'source', title: 'audit', content: [{ id: 'p', type: 'img', url: '/api/uploads/source-asset', children: [{ text: '' }] }], publishing: {}, variables: [], createdAt: '2026-10-02T00:00:00Z', updatedAt: '2026-10-02T00:00:00Z' }
  const file = new File([], 'a.underleaf'); Object.defineProperty(file, 'text', { value: async () => JSON.stringify(document) })
  await importFileWithRegistry(file, { desktop: false })
  expect(mocks.save.mock.calls[0][0].content[0].url).toBe('/api/uploads/source-asset')
  expect(mocks.upload).not.toHaveBeenCalled()
})
