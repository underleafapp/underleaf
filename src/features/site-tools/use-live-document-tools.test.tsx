import { act, cleanup, fireEvent, render, renderHook, waitFor } from "@testing-library/react"
import { StrictMode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { resetDocumentStore, useDocumentStore } from "@/editor/document/store"
import { LiveDocumentToolsPanel } from "./live-document-tools-panel"
import { useLiveDocumentTools } from "./use-live-document-tools"
import type { WebMCPModelContext, WebMCPTool } from "./browser-adapter"
import type { ToolDocumentPort, ToolServiceResult } from "./types"
import type { LiveDocumentToolsState } from "./use-live-document-tools"

let activeDocumentId = "live-one"
let modelContextDescriptor: PropertyDescriptor | undefined

function createPort(canEdit: () => boolean): ToolDocumentPort {
  const documentId = activeDocumentId
  return {
    read: () => ({
      documentId,
      revision: `${documentId}:0`,
      snapshot: { content: [], title: "Live document", publishing: {}, variables: [] },
      writable: canEdit(),
    }),
    apply: vi.fn(),
    save: vi.fn(async () => ({ success: true })),
    compile: vi.fn(async () => ({ success: true, diagnostics: [] })),
    undo: vi.fn(() => true),
  }
}

function makeContext() {
  const tools = new Map<string, WebMCPTool>()
  const target: WebMCPModelContext = {
    registerTool: vi.fn((tool) => { tools.set(tool.name, tool) }),
    unregisterTool: vi.fn((name) => { tools.delete(name) }),
  }
  Object.defineProperty(document, "modelContext", { configurable: true, value: target })
  return { target, tools }
}

function makePanelState(overrides: Partial<LiveDocumentToolsState> = {}): LiveDocumentToolsState {
  return {
    supported: true,
    connected: true,
    registered: true,
    editingEnabled: true,
    registrationError: null,
    activity: {
      id: "change-1", toolName: "applyDocumentChanges", status: "partial",
      message: "Changes are applied; saving needs attention", startedAt: 1, updatedAt: 2,
      appliedRevision: "live-one:1",
      result: {
        success: false, toolName: "applyDocumentChanges", applied: true, saved: false,
        appliedRevision: "live-one:1",
        changes: { beforeNodeCount: 1, afterNodeCount: 1, changedNodeIds: ["intro"], details: [], metadataChanged: false },
      },
    },
    review: {
      success: true,
      toolName: "showChanges",
      changes: {
        beforeNodeCount: 1, afterNodeCount: 1, changedNodeIds: ["intro"], metadataChanged: false,
        details: [{ id: "intro", kind: "modified", before: { type: "p", preview: "Old opening" }, after: { type: "p", preview: "New opening" } }],
      },
    },
    undoRevision: "live-one:1",
    setConnected: vi.fn(), setEditingEnabled: vi.fn(), stop: vi.fn(),
    reviewChanges: vi.fn(async () => null), undoChanges: vi.fn(async () => null),
    ...overrides,
  }
}

beforeEach(() => {
  activeDocumentId = "live-one"
  modelContextDescriptor = Object.getOwnPropertyDescriptor(document, "modelContext")
  resetDocumentStore()
  useDocumentStore.setState({ isLoaded: true, id: activeDocumentId, title: "Live document", createdAt: "2026-10-11T00:00:00Z" })
})

afterEach(() => {
  cleanup()
  if (modelContextDescriptor) Object.defineProperty(document, "modelContext", modelContextDescriptor)
  else Reflect.deleteProperty(document, "modelContext")
  resetDocumentStore()
})

describe("live document tools hook", () => {
  it("captures review baselines only after consent, including reconnects", async () => {
    const { tools } = makeContext()
    let title = "Before consent"
    const read = vi.fn(() => ({
      documentId: "live-one", revision: `live-one:${title}`,
      snapshot: { content: [], title, publishing: {}, variables: [] }, writable: false,
    }))
    const factory = () => ({ ...createPort(() => false), read })
    const { result } = renderHook(() => useLiveDocumentTools("live-one", factory))
    expect(read).not.toHaveBeenCalled()
    title = "User changed this before connecting"
    act(() => result.current.setConnected(true))
    await waitFor(() => expect(result.current.registered).toBe(true))
    let reviewed!: ToolServiceResult
    await act(async () => { reviewed = await tools.get("showChanges")!.execute({}) })
    expect(reviewed.changes).toMatchObject({ metadataChanged: false, changedNodeIds: [] })
    act(() => result.current.setConnected(false))
    title = "Changed while disconnected"
    act(() => result.current.setConnected(true))
    await waitFor(() => expect(result.current.registered).toBe(true))
    await act(async () => { reviewed = await tools.get("showChanges")!.execute({}) })
    expect(reviewed.changes).toMatchObject({ metadataChanged: false, changedNodeIds: [] })
  })

  it("connects on explicit consent, retains native read access, and revokes callbacks on disable", async () => {
    const { tools } = makeContext()
    const { result } = renderHook(({ id }) => useLiveDocumentTools(id, createPort), { initialProps: { id: "live-one" } })
    await waitFor(() => expect(result.current.supported).toBe(true))
    expect(result.current.connected).toBe(false)

    act(() => result.current.setConnected(true))
    await waitFor(() => expect(result.current.registered).toBe(true))
    act(() => result.current.setEditingEnabled(true))
    expect(result.current.editingEnabled).toBe(true)
    const retainedRead = tools.get("getDocumentContext")!
    let readResult!: Awaited<ReturnType<typeof retainedRead.execute>>
    await act(async () => { readResult = await retainedRead.execute({}) })
    expect(readResult).toMatchObject({ success: true, documentId: "live-one" })

    act(() => result.current.setConnected(false))
    await waitFor(() => expect(result.current.connected).toBe(false))
    await act(async () => { readResult = await retainedRead.execute({}) })
    expect(readResult).toMatchObject({ success: false, error: { code: "TOOL_UNAVAILABLE" } })
    expect(result.current.editingEnabled).toBe(false)
  })

  it("does not register in unsupported browsers and resets consent and review state on navigation", async () => {
    const unsupported = renderHook(() => useLiveDocumentTools("live-one", createPort))
    expect(unsupported.result.current.supported).toBe(false)
    unsupported.unmount()

    const { tools } = makeContext()
    const { result, rerender } = renderHook(({ id }) => useLiveDocumentTools(id, createPort), { initialProps: { id: "live-one" } })
    act(() => result.current.setConnected(true))
    await waitFor(() => expect(result.current.registered).toBe(true))
    const oldRead = tools.get("getDocumentContext")!
    activeDocumentId = "live-two"
    useDocumentStore.setState({ id: activeDocumentId, globalRevision: 0 })
    rerender({ id: "live-two" })

    await waitFor(() => expect(result.current.connected).toBe(false))
    expect(result.current).toMatchObject({ editingEnabled: false, registered: false, activity: null, review: null, undoRevision: null })
    let oldResult!: Awaited<ReturnType<typeof oldRead.execute>>
    await act(async () => { oldResult = await oldRead.execute({}) })
    expect(oldResult).toMatchObject({ success: false, error: { code: "TOOL_UNAVAILABLE" } })
  })

  it("creates a fresh service across StrictMode effect replay", async () => {
    const { tools } = makeContext()
    const { result } = renderHook(() => useLiveDocumentTools("live-one", createPort), { wrapper: StrictMode })
    act(() => result.current.setConnected(true))
    await waitFor(() => expect(result.current.registered).toBe(true))
    let readResult!: Awaited<ReturnType<WebMCPTool["execute"]>>
    await act(async () => { readResult = await tools.get("getDocumentContext")!.execute({}) })
    expect(readResult).toMatchObject({ success: true, documentId: "live-one" })
  })

  it("keeps registration errors and failed reviews visible to assistive technology", async () => {
    const tools = makePanelState({
      connected: false, registered: false, editingEnabled: false,
      registrationError: "This browser requires a page reload before reconnecting document tools.",
      review: { success: false, toolName: "showChanges", error: { code: "REVIEW_FAILED", message: "The document changed during review." } } satisfies ToolServiceResult,
    })
    const { getByRole, getByText, rerender } = render(<LiveDocumentToolsPanel tools={tools} />)
    fireEvent.click(getByText("Live page AI tools"))
    expect(getByRole("status")).toHaveTextContent("could not be enabled")
    expect(document.querySelectorAll('[role="alert"]')).toHaveLength(2)
    expect(document.querySelector('[role="alert"]')).toHaveTextContent("requires a page reload")
    expect(document.querySelectorAll('[role="alert"]')[1]).toHaveTextContent("The document changed during review.")
    const successfulTools = makePanelState()
    rerender(<LiveDocumentToolsPanel tools={successfulTools} />)
    expect(getByRole("article")).toHaveTextContent("Before: Old opening")
    expect(getByRole("article")).toHaveTextContent("After: New opening")
    fireEvent.click(getByRole("button", { name: "Undo changes" }))
    expect(successfulTools.undoChanges).toHaveBeenCalledOnce()
  })

  it("hides all controls when WebMCP is unsupported", () => {
    const { container } = render(<LiveDocumentToolsPanel tools={makePanelState({ supported: false })} />)
    expect(container).toBeEmptyDOMElement()
  })
})
