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
import { useDocumentSnapshots } from '@/editor/document/use-document-snapshots'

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

it('H01: real normalized network status 0 retries automatically', async () => {
  mocks.save.mockRejectedValue(new DocumentStorageError('network', new ApiError('network', 0)))
  const h = renderHook(() => useDocumentAutosave(editor()))
  act(() => h.result.current.onValueChange())
  await act(async () => { await h.result.current.saveNow(); await vi.advanceTimersByTimeAsync(30_000) })
  expect(mocks.save.mock.calls.length).toBeGreaterThan(1)
  expect(store.getState().saveStatus).toBe('error')
  act(() => store.getState().markSaved())
})

it('H02: retry keeps the complete request identity', async () => {
  mocks.save.mockRejectedValueOnce(new DocumentStorageError('503', { status: 503 }))
  const h = renderHook(() => useDocumentAutosave(editor()))
  act(() => h.result.current.onValueChange())
  await act(async () => { await h.result.current.saveNow(); await vi.advanceTimersByTimeAsync(1_000) })
  expect(mocks.save).toHaveBeenCalledTimes(2)
  const [a, b] = mocks.save.mock.calls
  expect(a[1].mutationId).toBe(b[1].mutationId)
  expect(a[0]).toEqual(b[0]); expect(a[1].clientVersion).toBe(b[1].clientVersion)
})

it('H03: manual Save during an autosave retains the manual checkpoint', async () => {
  let resolve!: (value: { version: number }) => void
  mocks.save.mockReturnValueOnce(new Promise((r) => { resolve = r }))
  const h = renderHook(() => useDocumentAutosave(editor()))
  act(() => h.result.current.onValueChange())
  let pending!: Promise<void>
  act(() => { pending = h.result.current.saveNow() })
  await act(async () => { await h.result.current.saveNow({ manualSnapshot: true }) })
  await act(async () => { resolve({ version: 2 }); await pending })
  expect(mocks.snapshot.mock.calls.map((call) => call[2].type)).toEqual(['manual_save'])
})

it('H04: a failed initial creation remains dirty but is scheduled for retry', async () => {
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
  expect(mocks.save.mock.calls.length).toBeGreaterThan(1)
  expect(store.getState().globalRevision).not.toBe(store.getState().savedRevision)
  act(() => store.getState().markSaved()); saving.unmount()
})

it('H05: missing existing document is not recreated', async () => {
  resetDocumentStore(); mocks.load.mockResolvedValue({ ok: false, reason: 'not-found' })
  renderHook(() => { const initialContentRef = useRef<Value | null>(null); useDocumentLoader({ requestedId: 'deleted', creationRequested: false, initialContentRef }) })
  await act(async () => { await Promise.resolve(); await Promise.resolve() })
  expect(mocks.save).not.toHaveBeenCalled(); expect(store.getState().errorReason).toBe('not-found')
})

it('H06: a save barrier on an old owner cannot acknowledge a different document', async () => {
  const h = renderHook(() => useDocumentAutosave(editor()))
  act(() => store.setState({ id: 'B', cloudVersion: 99, globalRevision: 0, savedRevision: 0, saveStatus: 'saved' }))
  expect(await h.result.current.saveBarrier()).toEqual({ success: false, version: 0 })
  expect(mocks.save).not.toHaveBeenCalled()
})

it('H07: discarding during an in-flight save reschedules subsequent edits', async () => {
  let resolve!: (value: { version: number }) => void
  mocks.save.mockReturnValueOnce(new Promise((r) => { resolve = r }))
  const h = renderHook(() => useDocumentAutosave(editor()))
  act(() => h.result.current.onValueChange())
  let pending!: Promise<void>; act(() => { pending = h.result.current.saveNow() })
  await act(async () => { h.result.current.discardPendingChanges(); await Promise.resolve() })
  act(() => h.result.current.onValueChange())
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
  await act(async () => { resolve({ version: 2 }); await pending; await vi.advanceTimersByTimeAsync(60_000) })
  expect(mocks.save).toHaveBeenCalledTimes(2)
  expect(mocks.save.mock.calls[1][1].clientVersion).toBe(2)
  expect(store.getState().globalRevision).toBe(store.getState().savedRevision)
  act(() => store.getState().markSaved())
})

it('invalid live data fails the save barrier while preserving the editor value', async () => {
  const live = editor()
  live.children = [{ id: 'image', type: 'img', url: 'blob:temporary', file: new File(['bytes'], 'x.png'), children: [{ text: '' }] }] as Value
  const h = renderHook(() => useDocumentAutosave(live))
  act(() => h.result.current.onValueChange())
  let result!: { success: boolean }
  await act(async () => { result = await h.result.current.saveBarrier() })
  expect(result.success).toBe(false)
  expect(mocks.save).not.toHaveBeenCalled()
  expect(live.children[0].file).toBeInstanceOf(File)
  expect(store.getState().saveStatus).toBe('error')
  act(() => store.getState().markSaved())
})

it('H08: StrictMode replay adopts initial native save acknowledgement', async () => {
  resetDocumentStore(); mocks.desktop.mockReturnValue(true)
  let finish!: (value: { version: number; filePath: string }) => void
  mocks.local.mockReturnValueOnce(new Promise((r) => { finish = r }))
  renderHook(() => { const initialContentRef = useRef<Value | null>(null); useDocumentLoader({ requestedId: 'new', creationRequested: true, initialContentRef }) }, { wrapper: StrictMode })
  await act(async () => { await Promise.resolve(); await Promise.resolve() })
  expect(mocks.local).toHaveBeenCalledTimes(1)
  expect(store.getState().isLoaded).toBe(false)
  await act(async () => { finish({ version: 1, filePath: '/Documents/a.underleaf' }); await Promise.resolve() })
  expect(store.getState().filePath).toBe('/Documents/a.underleaf')
  expect(store.getState().saveStatus).toBe('saved')
})

it('H09: a rejected document switch retains the mounted live content', async () => {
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
  expect(mounts).toBe(1)
  expect(JSON.stringify(live.children)).toContain('UNSAVED')
  act(() => store.getState().markSaved())
})

it('native unload uses the prompt fallback while IPC saving is pending', async () => {
  mocks.desktop.mockReturnValue(true)
  act(() => store.setState({ filePath: '/Documents/a.underleaf' }))
  const h = renderHook(() => useDocumentAutosave(editor()))
  act(() => h.result.current.onValueChange())
  const event = new Event('beforeunload', { cancelable: true })
  await act(async () => { window.dispatchEvent(event); await Promise.resolve() })
  expect(event.defaultPrevented).toBe(true)
  expect(mocks.local).toHaveBeenCalled()
})

it('a hung save cannot hold the departure barrier indefinitely', async () => {
  let finish!: (value: { version: number }) => void
  mocks.save.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  const h = renderHook(() => useDocumentAutosave(editor()))
  act(() => h.result.current.onValueChange())
  let result!: Promise<{ success: boolean; version: number }>
  act(() => { result = h.result.current.saveBarrier() })
  await act(async () => { await vi.advanceTimersByTimeAsync(35_100) })
  expect(await result).toMatchObject({ success: false })
  expect(store.getState().savedRevision).not.toBe(store.getState().globalRevision)
  await act(async () => { finish({ version: 2 }); await Promise.resolve() })
})

it('StrictMode creates an unrequested native document once and acknowledges it', async () => {
  resetDocumentStore(); mocks.desktop.mockReturnValue(true)
  let finish!: (value: { version: number; filePath: string }) => void
  mocks.local.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  renderHook(() => { const initialContentRef = useRef<Value | null>(null); useDocumentLoader({ creationRequested: true, initialContentRef }) }, { wrapper: StrictMode })
  await act(async () => { await Promise.resolve() })
  expect(mocks.local).toHaveBeenCalledTimes(1)
  await act(async () => { finish({ version: 1, filePath: '/Documents/a.underleaf' }); await Promise.resolve() })
  expect(store.getState().filePath).toBe('/Documents/a.underleaf')
  expect(store.getState().saveStatus).toBe('saved')
})

it('the historical 32-bit collision does not suppress different snapshots', async () => {
  const h = renderHook(useDocumentSnapshots)
  await act(async () => { h.result.current.captureSnapshot(doc('A', '17iql9e/91991'), 'auto_save'); await Promise.resolve() })
  await act(async () => { h.result.current.captureSnapshot(doc('A', '1dv3oez/93698'), 'auto_save'); await Promise.resolve() })
  expect(mocks.snapshot).toHaveBeenCalledTimes(2)
})

it('B01: new document is saved and loaded before route navigation can invoke a blocker', async () => {
  resetDocumentStore()
  const navigation = vi.fn(() => {
    const state = store.getState()
    expect(state.isLoaded).toBe(true)
    expect(state.globalRevision).toBe(state.savedRevision)
    expect(state.saveStatus).toBe('saved')
  })
  renderHook(() => {
    const ref = useRef<Value | null>(null)
    useDocumentLoader({ creationRequested: true, initialContentRef: ref, onDraftIdChange: navigation })
  })
  await act(async () => { await Promise.resolve(); await Promise.resolve() })
  expect(navigation).toHaveBeenCalledOnce()
})
