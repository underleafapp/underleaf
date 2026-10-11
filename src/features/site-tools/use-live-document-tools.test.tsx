import { act, cleanup, render, renderHook, waitFor } from "@testing-library/react"
import { StrictMode } from "react"
import type { PlateEditor } from "platejs/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { resetDocumentStore, useDocumentStore } from "@/editor/document/store"
import { LiveDocumentTools } from "./live-document-tools"
import { useLiveDocumentTools } from "./use-live-document-tools"
import type { WebMCPModelContext, WebMCPTool } from "./browser-adapter"
import type { ToolDocumentPort, ToolDocumentSnapshot, ToolServiceResult } from "./types"
import * as modelContext from "./model-context"
import { agentRuntime } from "./runtime"

const mocks = vi.hoisted(() => ({ error: vi.fn(), registerCommands: vi.fn() }))
vi.mock("sonner", () => ({ toast: { error: mocks.error } }))
vi.mock("@/components/command-menu-context", () => ({ useRegisterCommands: mocks.registerCommands }))
vi.mock("./editor-port", () => ({ createEditorDocumentToolPort: ({ canEdit }: { canEdit: () => boolean }) => createPort(canEdit) }))

let activeDocumentId = "live-one"
let modelContextDescriptor: PropertyDescriptor | undefined

function createPort(canEdit: () => boolean): ToolDocumentPort {
  const documentId = activeDocumentId
  let revision = 0
  let snapshot: ToolDocumentSnapshot = { content: [], title: "Live document", publishing: {}, variables: [] }
  return {
    read: () => ({ documentId, revision: `${documentId}:${revision}`, snapshot, writable: canEdit() }),
    apply: vi.fn((next) => { snapshot = next; revision += 1 }),
    save: vi.fn(async () => ({ success: true })),
    compile: vi.fn(async () => ({ success: true, diagnostics: [] })),
    undo: vi.fn(() => true),
  }
}

function makeContext(removable = true) {
  const tools = new Map<string, WebMCPTool>()
  const target: WebMCPModelContext = {
    registerTool: vi.fn((tool) => {
      if (tools.has(tool.name)) throw new Error("duplicate registration")
      tools.set(tool.name, tool)
    }),
    ...(removable ? { unregisterTool: vi.fn((name: string) => { tools.delete(name) }) } : {}),
  }
  Object.defineProperty(document, "modelContext", { configurable: true, value: target })
  return { target, tools }
}

beforeEach(() => {
  activeDocumentId = "live-one"
  modelContextDescriptor = Object.getOwnPropertyDescriptor(document, "modelContext")
  mocks.error.mockClear()
  mocks.registerCommands.mockClear()
  resetDocumentStore()
  useDocumentStore.setState({ isLoaded: true, id: activeDocumentId, title: "Live document", createdAt: "2026-10-11T00:00:00Z" })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  if (modelContextDescriptor) Object.defineProperty(document, "modelContext", modelContextDescriptor)
  else Reflect.deleteProperty(document, "modelContext")
  resetDocumentStore()
})

describe("automatic live document tools", () => {
  it("registers read and edit tools without toggles and saves a native edit", async () => {
    const { tools } = makeContext()
    const { result } = renderHook(() => useLiveDocumentTools("live-one", createPort))
    await waitFor(() => expect(result.current.registered).toBe(true))
    expect(tools.size).toBe(6)
    let context!: ToolServiceResult
    await act(async () => { context = await tools.get("getDocumentContext")!.execute({}) })
    expect(context).toMatchObject({ success: true, documentId: "live-one", writable: true })
    let edited!: ToolServiceResult
    await act(async () => {
      edited = await tools.get("applyDocumentChanges")!.execute({
        documentId: context.documentId, expectedRevision: context.revision, operationId: "automatic-edit",
        operations: [{ name: "setTitle", args: { title: "Updated by the external agent" } }],
      })
    })
    expect(edited).toMatchObject({ success: true, applied: true, saved: true })
  })

  it("does no service work in unsupported browsers", () => {
    vi.spyOn(modelContext, "canUseLocalAgentConnection").mockReturnValue(false)
    const factory = vi.fn(createPort)
    const { result } = renderHook(() => useLiveDocumentTools("live-one", factory))
    expect(result.current.registered).toBe(false)
    expect(factory).not.toHaveBeenCalled()
  })

  it("allows direct read and edit in an ordinary local browser without WebMCP", async () => {
    vi.spyOn(modelContext, "getTopLevelModelContext").mockReturnValue(null)
    vi.spyOn(modelContext, "canUseLocalAgentConnection").mockReturnValue(true)
    const { result, unmount } = renderHook(() => useLiveDocumentTools("live-one", createPort))
    expect(result.current.registered).toBe(false)
    let context!: ToolServiceResult
    await act(async () => { context = await agentRuntime.execute("getDocumentContext", {}) as ToolServiceResult })
    expect(context).toMatchObject({ success: true, documentId: "live-one", writable: true })
    let edited!: ToolServiceResult
    await act(async () => {
      edited = await agentRuntime.execute("applyDocumentChanges", {
        documentId: context.documentId, expectedRevision: context.revision, operationId: "direct-only-edit",
        operations: [{ name: "setTitle", args: { title: "Edited without WebMCP" } }],
      }) as ToolServiceResult
    })
    expect(edited).toMatchObject({ success: true, applied: true, saved: true })
    unmount()
    await expect(agentRuntime.execute("getDocumentContext", {})).resolves.toMatchObject({ success: false, error: { code: "TOOL_UNAVAILABLE" } })
  })

  it.each([true, false])("automatically follows navigation with removable host=%s", async (removable) => {
    const { tools, target } = makeContext(removable)
    const { result, rerender } = renderHook(({ id }) => useLiveDocumentTools(id, createPort), { initialProps: { id: activeDocumentId } })
    await waitFor(() => expect(result.current.registered).toBe(true))
    const oldRead = tools.get("getDocumentContext")!
    activeDocumentId = "live-two"
    act(() => useDocumentStore.setState({ id: activeDocumentId, globalRevision: 0 }))
    let revoked!: ToolServiceResult
    await act(async () => { revoked = await oldRead.execute({}) })
    expect(revoked).toMatchObject({ success: false, error: { code: "TOOL_UNAVAILABLE" } })
    rerender({ id: activeDocumentId })
    await waitFor(() => expect(result.current.registered).toBe(true))
    let next!: ToolServiceResult
    await act(async () => { next = await tools.get("getDocumentContext")!.execute({}) })
    expect(next).toMatchObject({ success: true, documentId: "live-two", writable: true })
    if (!removable) expect(target.registerTool).toHaveBeenCalledTimes(6)
  })

  it("automatically registers in StrictMode without duplicate names on a host with no removal API", async () => {
    const { tools, target } = makeContext(false)
    const { result } = renderHook(() => useLiveDocumentTools("live-one", createPort), { wrapper: StrictMode })
    await waitFor(() => expect(result.current.registered).toBe(true))
    let read!: ToolServiceResult
    await act(async () => { read = await tools.get("getDocumentContext")!.execute({}) })
    expect(read).toMatchObject({ success: true, writable: true })
    expect(target.registerTool).toHaveBeenCalledTimes(6)
  })

  it("surfaces registration failure without a persistent panel", async () => {
    const { target } = makeContext()
    vi.mocked(target.registerTool).mockImplementation(() => { throw new Error("registration refused") })
    const { result } = renderHook(() => useLiveDocumentTools("live-one", createPort))
    await waitFor(() => expect(result.current.registrationError).toBe("registration refused"))
    expect(result.current.registered).toBe(false)
    expect(mocks.error).toHaveBeenCalledWith("registration refused", { id: "document-tools-registration" })
  })

  it("revokes retained callbacks and cancels pending compilation on unmount", async () => {
    const { tools } = makeContext()
    const compile = vi.fn(() => new Promise<{ success: boolean; diagnostics: string[] }>(() => {}))
    const factory = (canEdit: () => boolean) => ({ ...createPort(canEdit), compile })
    const { result, unmount } = renderHook(() => useLiveDocumentTools("live-one", factory))
    await waitFor(() => expect(result.current.registered).toBe(true))
    const retainedRead = tools.get("getDocumentContext")!
    let pending!: Promise<ToolServiceResult>
    act(() => { pending = tools.get("compileDocument")!.execute({}) })
    await waitFor(() => expect(compile).toHaveBeenCalledOnce())
    unmount()
    await expect(pending).resolves.toMatchObject({ success: false, error: { code: "CANCELLED" } })
    await expect(retainedRead.execute({})).resolves.toMatchObject({ error: { code: "TOOL_UNAVAILABLE" } })
  })

  it("renders no floating UI; application tools own the command palette actions", async () => {
    makeContext()
    const { container } = render(<LiveDocumentTools editor={{} as PlateEditor} documentId="live-one" saveBarrier={async () => ({ success: true, version: 1 })} />)
    expect(container).toBeEmptyDOMElement()
    expect(mocks.registerCommands).not.toHaveBeenCalled()
  })
})
