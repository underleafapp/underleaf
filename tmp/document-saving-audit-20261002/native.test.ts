// @vitest-environment node
import { expect, it, vi } from 'vitest'
import { deleteFile, listDirectory, moveFile } from '../../electron/commands/files'
import { makeCtx } from '../../electron/commands-test-harness'
import { ElectronDocumentPathService } from '@/editor/document/electron-document-path'
import { ElectronSnapshotRepository } from '@/editor/document/snapshot-repository'

it('N01: moving a sidecar keeps old draftId and makes every snapshot invisible', async () => {
  const ctx = makeCtx(); const source = '/Documents/Underleaf/a.underleaf'; const destination = '/Documents/Underleaf/b.underleaf'
  const snapshot = { id: 'snap', draftId: source, timestamp: Date.now(), title: 'audit', type: 'manual_save', nodeCount: 1, data: { title: 'audit', content: [{ id: 'p', type: 'p', children: [{ text: 'old' }] }], publishing: {}, variables: [] } }
  const stored = new Map([[source, 'document'], [`${source}.versions`, JSON.stringify([snapshot])]])
  ctx.fs.stat.mockImplementation(async (key: string) => stored.has(key) ? { isFile: true } : null)
  ctx.fs.readFileText.mockImplementation(async (key: string) => stored.get(key))
  ctx.fs.writeFileTextExclusive.mockImplementation(async (key: string, data: string) => { stored.set(key, data) })
  ctx.fs.unlink.mockImplementation(async (key: string) => { stored.delete(key) })
  await moveFile(ctx, { source, destination })
  const f = { read: vi.fn(async (key: string) => stored.get(key)!), write: vi.fn(), list: vi.fn(), documentsDirectory: vi.fn(), delete: vi.fn() }
  expect(await new ElectronSnapshotRepository(f, new ElectronDocumentPathService(f)).load(destination)).toEqual([])
  expect(JSON.parse(stored.get(`${destination}.versions`)!)).toHaveLength(1)
})

it('N02: uppercase extension move searches the wrong sidecar path', async () => {
  const ctx = makeCtx(); ctx.fs.readFileText.mockResolvedValue('data')
  await moveFile(ctx, { source: '/Documents/Underleaf/a.UNDERLEAF', destination: '/Documents/Underleaf/b.underleaf' })
  expect(ctx.fs.stat).toHaveBeenCalledWith('/Documents/Underleaf/a.UNDERLEAF.underleaf.versions')
  expect(ctx.fs.stat).not.toHaveBeenCalledWith('/Documents/Underleaf/a.underleaf.versions')
})

it('N03: sidecar failure occurs after original document is unlinked and does not roll back', async () => {
  const ctx = makeCtx(); ctx.fs.stat.mockImplementation(async (key: string) => key === '/Documents/Underleaf/a.underleaf.versions' ? { isFile: true } : null)
  ctx.fs.readFileText.mockResolvedValue('data')
  ctx.fs.writeFileTextExclusive.mockImplementation(async (key: string) => { if (key.endsWith('.versions')) throw new Error('ENOSPC') })
  await expect(moveFile(ctx, { source: '/Documents/Underleaf/a.underleaf', destination: '/Documents/Underleaf/b.underleaf' })).rejects.toThrow('ENOSPC')
  expect(ctx.fs.unlink).toHaveBeenCalledWith('/Documents/Underleaf/a.underleaf')
  expect(ctx.fs.unlink).not.toHaveBeenCalledWith('/Documents/Underleaf/b.underleaf')
})

it('N04: permanent delete never removes version history sidecar', async () => {
  const ctx = makeCtx()
  await deleteFile(ctx, { path: '/Documents/Underleaf/a.underleaf' })
  expect(ctx.fs.unlink.mock.calls).toEqual([['/Documents/Underleaf/a.underleaf']])
})

it('N05: native directory read failure looks like an empty directory to allocator', async () => {
  const ctx = makeCtx(); ctx.fs.listFileNames.mockRejectedValue(new Error('EACCES'))
  expect(await listDirectory(ctx, { path: '/Documents/Underleaf' })).toEqual([])
})
