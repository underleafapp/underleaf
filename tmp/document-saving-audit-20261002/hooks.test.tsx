import { act, cleanup, render, renderHook } from '@testing-library/react'
import { StrictMode, useRef, useState } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { PlateEditor } from 'platejs/react'
import type { Value } from 'platejs'

const mocks = vi.hoisted(() => ({ save: vi.fn(), local: vi.fn(), load: vi.fn(), snapshot: vi.fn(), desktop: vi.fn(() => false) }))
vi.mock('@/editor/document/storage', async (original) => ({ ...await original(), saveDocumentV2: mocks.save, saveLocalDocumentV2: mocks.local, loadDocumentV2: mocks.load, saveDocumentSnapshot: mocks.snapshot }))
vi.mock('@/lib/desktop-env', () => ({ isDesktop: mocks.desktop }))
vi.mock('@/lib/report-error', () => ({ captureSentryExceptionDeferred: vi.fn() }))
vi.mock('@/lib/analytics', () => ({ Analytics: { saveConflict: vi.fn() } }))

import { useDocumentAutosave, useDocument } from '@/editor/document/use-document'
import { useDocumentLoader } from '@/editor/document/use-document-loader'
import { resetDocumentStore, useDocumentStore as store } from '@/editor/document/store'
import { DocumentStorageError } from '@/editor/document/storage'
import { ApiError } from '@/lib/api-client'

const doc = (id = 'A', text = 'original') => ({ version: 2 as const, schemaRevision: 2 as const, id, title: 'audit', content: [{ id: 'p', type: 'p', children: [{ text }] }], publishing: {}, variables: [], createdAt: '2026-10-02T00:00:00Z', updatedAt: '2026-10-02T00:00:00Z' })
const editor = () => ({ children: doc().content }) as unknown as PlateEditor
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-10-02T00:00:00Z'))
  resetDocumentStore(); store.setState({ id: 'A', title: 'audit', isLoaded: true, createdAt: doc().createdAt, cloudVersion: 1, saveStatus: 'saved' })
  mocks.save.mockReset().mockResolvedValue({ version: 2 })
  mocks.local.mockReset().mockResolvedValue({ version: 1, filePath: '/Documents/a.underleaf' })
  mocks.load.mockReset().mockImplementation(async (id: string) => ({ ok: true, document: doc(id), cloudVersion: 1 }))
  mocks.snapshot.mockReset().mockResolvedValue('snapshot')
  mocks.desktop.mockReturnValue(false)
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
})
afterEach(() => { cleanup(); resetDocumentStore(); vi.useRealTimers() })

it('H01: real normalized network status 0 receives no autosave retry', async () => {
  mocks.save.mockRejectedValue(new DocumentStorageError('network', new ApiError('network', 0)))
  const h = renderHook(() => useDocumentAutosave(editor()))
  act(() => h.result.current.onValueChange())
  await act(async () => { await h.result.current.saveNow(); await vi.advanceTimersByTimeAsync(30_000) })
  expect(mocks.save).toHaveBeenCalledTimes(1)
  expect(store.getState().saveStatus).toBe('error')
  act(() => store.getState().markSaved())
})

it('H02: retry keeps mutation id but changes updatedAt (therefore the receipt hash)', async () => {
  mocks.save.mockRejectedValueOnce(new DocumentStorageError('503', { status: 503 }))
  const h = renderHook(() => useDocumentAutosave(editor()))
  act(() => h.result.current.onValueChange())
  await act(async () => { await h.result.current.saveNow(); await vi.advanceTimersByTimeAsync(1_000) })
  expect(mocks.save).toHaveBeenCalledTimes(2)
  const [a, b] = mocks.save.mock.calls
  expect(a[1].mutationId).toBe(b[1].mutationId)
  expect(a[0].updatedAt).not.toBe(b[0].updatedAt)
})

it('H03: manual Save during an autosave does not make a manual snapshot', async () => {
  let resolve!: (value: { version: number }) => void
  mocks.save.mockReturnValueOnce(new Promise((r) => { resolve = r }))
  const h = renderHook(() => useDocumentAutosave(editor()))
  act(() => h.result.current.onValueChange())
  let pending!: Promise<void>
  act(() => { pending = h.result.current.saveNow() })
  await act(async () => { await h.result.current.saveNow({ manualSnapshot: true }) })
  await act(async () => { resolve({ version: 2 }); await pending })
  expect(mocks.snapshot.mock.calls.map((call) => call[2].type)).toEqual(['auto_save'])
})

it('H04: a failed initial creation remains dirty but is never scheduled for retry', async () => {
  resetDocumentStore(); mocks.load.mockResolvedValue({ ok: false, reason: 'not-found' }); mocks.save.mockRejectedValue(new Error('temporary'))
  const h = renderHook(() => {
    const initialContentRef = useRef<Value | null>(null)
    useDocumentLoader({ requestedId: 'new', creationRequested: true, initialContentRef })
    return initialContentRef
  })
  await act(async () => { await Promise.resolve(); await Promise.resolve() })
  expect(store.getState().saveStatus).toBe('error')
  const saving = renderHook(() => useDocumentAutosave({ children: h.result.current.current } as unknown as PlateEditor))
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
  expect(mocks.save).toHaveBeenCalledTimes(1)
  expect(store.getState().globalRevision).not.toBe(store.getState().savedRevision)
  store.getState().markSaved(); saving.unmount()
})

it('H05: missing existing document is automatically recreated at its old id', async () => {
  resetDocumentStore(); mocks.load.mockResolvedValue({ ok: false, reason: 'not-found' })
  renderHook(() => { const initialContentRef = useRef<Value | null>(null); useDocumentLoader({ requestedId: 'deleted', creationRequested: false, initialContentRef }) })
  await act(async () => { await Promise.resolve(); await Promise.resolve() })
  expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ id: 'deleted', content: [{ id: 'initial-p', type: 'p', children: [{ text: '' }] }] }), expect.anything())
})

it('H06: a save barrier on an old owner can acknowledge the new clean document', async () => {
  const h = renderHook(() => useDocumentAutosave(editor()))
  act(() => store.setState({ id: 'B', cloudVersion: 99, globalRevision: 0, savedRevision: 0, saveStatus: 'saved' }))
  expect(await h.result.current.saveBarrier()).toEqual({ success: true, version: 99 })
  expect(mocks.save).not.toHaveBeenCalled()
})

it('H07: discarding during an in-flight save strands subsequent edits', async () => {
  let resolve!: (value: { version: number }) => void
  mocks.save.mockReturnValueOnce(new Promise((r) => { resolve = r }))
  const h = renderHook(() => useDocumentAutosave(editor()))
  act(() => h.result.current.onValueChange())
  let pending!: Promise<void>; act(() => { pending = h.result.current.saveNow() })
  await act(async () => { h.result.current.discardPendingChanges(); await Promise.resolve() })
  act(() => h.result.current.onValueChange())
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
  await act(async () => { resolve({ version: 2 }); await pending; await vi.advanceTimersByTimeAsync(60_000) })
  expect(mocks.save).toHaveBeenCalledTimes(1)
  expect(store.getState().globalRevision).not.toBe(store.getState().savedRevision)
  act(() => store.getState().markSaved())
})

it('H08: StrictMode replay abandons initial native save acknowledgement', async () => {
  resetDocumentStore(); mocks.desktop.mockReturnValue(true)
  let finish!: (value: { version: number; filePath: string }) => void
  mocks.local.mockReturnValueOnce(new Promise((r) => { finish = r }))
  renderHook(() => { const initialContentRef = useRef<Value | null>(null); useDocumentLoader({ requestedId: 'new', creationRequested: true, initialContentRef }) }, { wrapper: StrictMode })
  await act(async () => { await Promise.resolve(); await Promise.resolve() })
  expect(mocks.local).toHaveBeenCalledTimes(1)
  expect(store.getState().isLoaded).toBe(true)
  await act(async () => { finish({ version: 1, filePath: '/Documents/a.underleaf' }); await Promise.resolve() })
  expect(store.getState().filePath).toBeNull()
  expect(store.getState().saveStatus).toBe('saving')
})

it('H09: a rejected document switch unmounts live content and restores stale hydration', async () => {
  resetDocumentStore()
  let choose!: (id: string) => void
  let live!: PlateEditor
  let autosave!: ReturnType<typeof useDocumentAutosave>
  let mounts = 0
  function Editor({ content }: { content: Value }) {
    const ref = useRef({ children: structuredClone(content) } as unknown as PlateEditor)
    live = ref.current; autosave = useDocumentAutosave(live)
    useState(() => { mounts += 1; return 0 })
    return <div>{JSON.stringify(live.children)}</div>
  }
  function Host() {
    const [id, setId] = useState('A'); choose = setId
    const document = useDocument({ selectedDraftId: id, onDraftIdChange: setId })
    return document.isLoaded ? <Editor key={document.id} content={document.initialContent!} /> : <div>loading</div>
  }
  render(<Host />)
  await act(async () => { await Promise.resolve(); await Promise.resolve() })
  act(() => { live.children = doc('A', 'UNSAVED').content as Value; autosave.onValueChange() })
  mocks.save.mockRejectedValue(new DocumentStorageError('denied', { status: 400 }))
  await act(async () => { choose('B'); await Promise.resolve(); await Promise.resolve() })
  await act(async () => { await Promise.resolve(); await Promise.resolve() })
  expect(store.getState().id).toBe('A')
  expect(mounts).toBeGreaterThan(1)
  expect(JSON.stringify(live.children)).toContain('original')
  expect(JSON.stringify(live.children)).not.toContain('UNSAVED')
  store.getState().markSaved()
})
