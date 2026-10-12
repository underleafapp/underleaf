// @vitest-environment node
import { afterEach, expect, it } from 'vitest'
import * as fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { deleteFile, listDirectory, moveFile, writeUnderleafFile } from './commands/files'
import { makeCtx } from './commands-test-harness'
import { PathAuthorizer } from './command-context'
import { withFileLock } from './file-lock'
import { replaceFilePreservingMode } from './atomic-file'
import { createDocumentOperationService } from '@underleaf/application-core/operations'
import { UNDERLEAF_DOCUMENT_SCHEMA } from '@underleaf/document-core/schema'
import { LocalDocumentRepository } from '@underleaf/runtime-node/documents/local-repository'

const directories: string[] = []
afterEach(async () => { for (const directory of directories.splice(0)) await fs.rm(directory, { recursive: true, force: true }) })

it('N01: moves rewrite history ownership to the destination', async () => {
  const ctx = makeCtx(); const source = '/Documents/Underleaf/a.underleaf'; const destination = '/Documents/Underleaf/b.underleaf'
  const snapshot = { id: 'snap', draftId: source, timestamp: Date.now(), title: 'audit', type: 'manual_save', nodeCount: 1, data: { title: 'audit', content: [{ id: 'p', type: 'p', children: [{ text: 'old' }] }], publishing: {}, variables: [] } }
  const stored = new Map([[source, 'document'], [`${source}.versions`, JSON.stringify([snapshot])]])
  ctx.fs.stat.mockImplementation(async (key: string) => stored.has(key) ? { isFile: true } : null)
  ctx.fs.readFileText.mockImplementation(async (key: string) => stored.get(key))
  ctx.fs.writeFileTextExclusive.mockImplementation(async (key: string, data: string) => { stored.set(key, data) })
  ctx.fs.unlink.mockImplementation(async (key: string) => { stored.delete(key) })
  await moveFile(ctx, { source, destination })
  expect(JSON.parse(stored.get(`${destination}.versions`)!)[0].draftId).toBe(destination)
  expect(JSON.parse(stored.get(`${destination}.versions`)!)).toHaveLength(1)
})

it('N02: uppercase extensions use the shared sidecar path', async () => {
  const ctx = makeCtx(); ctx.fs.readFileText.mockResolvedValue('data')
  await moveFile(ctx, { source: '/Documents/Underleaf/a.UNDERLEAF', destination: '/Documents/Underleaf/b.underleaf' })
  expect(ctx.fs.stat).not.toHaveBeenCalledWith('/Documents/Underleaf/a.UNDERLEAF.underleaf.versions')
  expect(ctx.fs.stat).toHaveBeenCalledWith('/Documents/Underleaf/a.underleaf.versions')
})

it('N03: sidecar failure preserves the original and rolls back staged copies', async () => {
  const ctx = makeCtx(); ctx.fs.stat.mockImplementation(async (key: string) => key === '/Documents/Underleaf/a.underleaf.versions' ? { isFile: true } : null)
  ctx.fs.readFileText.mockImplementation(async (key: string) => key.endsWith('.versions') ? '[]' : 'data')
  ctx.fs.writeFileTextExclusive.mockImplementation(async (key: string) => { if (key.endsWith('.versions')) throw new Error('ENOSPC') })
  ctx.fs.unlink.mockResolvedValue(undefined)
  await expect(moveFile(ctx, { source: '/Documents/Underleaf/a.underleaf', destination: '/Documents/Underleaf/b.underleaf' })).rejects.toThrow('ENOSPC')
  expect(ctx.fs.unlink).not.toHaveBeenCalledWith('/Documents/Underleaf/a.underleaf')
  expect(ctx.fs.unlink).toHaveBeenCalledWith('/Documents/Underleaf/b.underleaf')
})

it('N04: permanent deletion removes document history', async () => {
  const ctx = makeCtx(); ctx.fs.stat.mockResolvedValue({ isFile: true })
  await deleteFile(ctx, { path: '/Documents/Underleaf/a.underleaf' })
  expect(ctx.fs.unlink.mock.calls).toEqual([['/Documents/Underleaf/a.underleaf.versions'], ['/Documents/Underleaf/a.underleaf']])
})

it('N05: directory failures propagate to the allocator', async () => {
  const ctx = makeCtx(); ctx.fs.listFileNames.mockRejectedValue(new Error('EACCES'))
  await expect(listDirectory(ctx, { path: '/Documents/Underleaf' })).rejects.toThrow('EACCES')
})

it('real filesystem locks serialize competing CAS writes and exclusive creation', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'underleaf-save-'))
  directories.push(directory)
  const filePath = path.join(directory, 'a.underleaf')
  const ctx = makeCtx({ authorizer: new PathAuthorizer(directory, directory) })
  ctx.fs.withFileLock = withFileLock
  ctx.fs.readFileText.mockImplementation(key => fs.readFile(key, 'utf8'))
  ctx.fs.writeFileText.mockImplementation((key, data) => fs.writeFile(key, data, 'utf8'))
  ctx.fs.writeFileTextExclusive.mockImplementation((key, data) => fs.writeFile(key, data, { flag: 'wx' }))
  ctx.fs.replaceFile.mockImplementation((source, destination) => replaceFilePreservingMode(fs, source, destination))
  ctx.fs.unlink.mockImplementation(key => fs.unlink(key))
  await writeUnderleafFile(ctx, { path: filePath, data: 'original', exclusive: true })
  const results = await Promise.allSettled([
    writeUnderleafFile(ctx, { path: filePath, data: 'writer A', expectedContent: 'original' }),
    writeUnderleafFile(ctx, { path: filePath, data: 'writer B', expectedContent: 'original' }),
  ])
  expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1)
  expect(results.find(result => result.status === 'rejected')).toMatchObject({ reason: expect.objectContaining({ message: expect.stringContaining('LOCAL_VERSION_CONFLICT') }) })
  const current = await fs.readFile(filePath, 'utf8')
  await expect(writeUnderleafFile(ctx, { path: filePath, data: 'replacement', exclusive: true })).rejects.toMatchObject({ code: 'EEXIST' })
  expect(await fs.readFile(filePath, 'utf8')).toBe(current)
  expect((await fs.readdir(directory)).filter(name => name.endsWith('.lock'))).toEqual([])
})

it('desktop and local runtime saves share one real-file CAS lock', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'underleaf-desktop-runtime-save-'))
  directories.push(directory)
  const filePath = path.join(directory, 'shared.underleaf')
  const target = { kind: 'local' as const, path: 'shared.underleaf' }
  const original = UNDERLEAF_DOCUMENT_SCHEMA.parse({
    version: 2,
    schemaRevision: 2,
    id: 'shared-document',
    title: 'Original',
    content: [{ id: 'paragraph-1', type: 'p', children: [{ text: 'Stable content' }] }],
    createdAt: '2026-10-11',
    updatedAt: '2026-10-11',
  })
  const originalText = `${JSON.stringify(original, null, 2)}\n`
  await fs.writeFile(filePath, originalText, 'utf8')

  const ctx = makeCtx({ authorizer: new PathAuthorizer(directory, directory) })
  ctx.fs.withFileLock = withFileLock
  ctx.fs.readFileText.mockImplementation(key => fs.readFile(key, 'utf8'))
  ctx.fs.writeFileText.mockImplementation((key, data) => fs.writeFile(key, data, 'utf8'))
  ctx.fs.writeFileTextExclusive.mockImplementation((key, data) => fs.writeFile(key, data, { flag: 'wx' }))
  ctx.fs.replaceFile.mockImplementation((source, destination) => replaceFilePreservingMode(fs, source, destination))
  ctx.fs.unlink.mockImplementation(key => fs.unlink(key))

  const repository = new LocalDocumentRepository(directory)
  const initial = await repository.read(target)
  if (initial.kind !== 'found' || !initial.snapshot.fileDigest) throw new Error('Local runtime did not read the shared fixture.')
  const service = createDocumentOperationService({ repository })
  const desktopDocument = { ...original, title: 'Desktop winner' }
  const [desktop, runtime] = await Promise.allSettled([
    writeUnderleafFile(ctx, {
      path: filePath,
      data: `${JSON.stringify(desktopDocument, null, 2)}\n`,
      expectedContent: originalText,
    }),
    service.apply({
      apiVersion: 1,
      operationId: 'runtime-save-race',
      target,
      expectedRevision: { fileDigest: initial.snapshot.fileDigest },
      operations: [{ name: 'setTitle', args: { title: 'Runtime winner' } }],
    }, { source: 'cli' }),
  ])

  const desktopWon = desktop.status === 'fulfilled'
  const runtimeWon = runtime.status === 'fulfilled' && runtime.value.ok
  expect(Number(desktopWon) + Number(runtimeWon)).toBe(1)
  const stored = UNDERLEAF_DOCUMENT_SCHEMA.parse(JSON.parse(await fs.readFile(filePath, 'utf8')))
  expect(stored.title).toBe(desktopWon ? 'Desktop winner' : 'Runtime winner')
  if (!runtimeWon) {
    expect(runtime).toMatchObject({ status: 'fulfilled', value: { ok: false, error: { code: 'STALE_REVISION' } } })
  }
})

it('history unlink failure restores the original document and removes staged destinations', async () => {
  const source = '/Documents/Underleaf/a.underleaf'; const destination = '/Documents/Underleaf/b.underleaf'
  const stored = new Map([[source, 'original'], [`${source}.versions`, '[]']])
  const ctx = makeCtx()
  ctx.fs.stat.mockImplementation(async key => stored.has(key) ? { isFile: true } : null)
  ctx.fs.readFileText.mockImplementation(async key => stored.get(key))
  ctx.fs.writeFileTextExclusive.mockImplementation(async (key, data) => { stored.set(key, data) })
  ctx.fs.unlink.mockImplementation(async key => { if (key === `${source}.versions`) throw new Error('EACCES'); stored.delete(key) })
  await expect(moveFile(ctx, { source, destination })).rejects.toThrow('EACCES')
  expect(stored.get(source)).toBe('original')
  expect(stored.has(`${source}.versions`)).toBe(true)
  expect(stored.has(destination)).toBe(false)
})

it('concurrent stale-lock reclamation never removes a new live owner', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'underleaf-lock-'))
  directories.push(directory)
  const file = path.join(directory, 'a.underleaf')
  const lock = path.join(directory, '.a.underleaf.lock')
  await fs.mkdir(lock)
  await fs.writeFile(path.join(lock, 'owner-2147483647-dead'), '')
  let active = 0
  let peak = 0
  await Promise.all(Array.from({ length: 5 }, () => withFileLock(file, async () => {
    active++; peak = Math.max(peak, active)
    await new Promise(resolve => setTimeout(resolve, 10))
    expect((await fs.readdir(lock)).length).toBe(1)
    active--
  })))
  expect(peak).toBe(1)
})
