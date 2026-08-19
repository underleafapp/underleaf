import { describe, it, expect, vi, beforeEach } from "vitest"
import { renderHook, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { useCompile, useExportDocx } from "./use-compile"
import type { ReactNode } from "react"
import { useCompileStore } from "./compile-store"
import { useDraftStore } from "./draft-store"

vi.mock("./api", () => ({
  submitCompile: vi.fn(),
  submitDocxExport: vi.fn(),
  warmTypst: vi.fn(),
}))

vi.mock("./typst", () => ({
  CompileError: class CompileError extends Error {
    constructor(m: string) { super(m); this.name = "CompileError" }
  },
}))

vi.mock("./report-compile", () => ({
  reportCompileError: vi.fn(),
}))

const { submitCompile, submitDocxExport } = await import("./api")
const { reportCompileError } = await import("./report-compile")

const MOCK_RESULT = {
  pdf: new Uint8Array([1, 2, 3]),
  diagnostics: [],
  elapsedMs: 0,
  initWaitMs: 0,
  engineWasReady: true,
}

function createWrapper() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )
}

describe("useCompile", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useCompileStore.getState().resetCompile()
    useDraftStore.getState().resetDraftStore()
  })

  it("calls submitCompile on mutation", async () => {
    vi.mocked(submitCompile).mockResolvedValue(MOCK_RESULT)
    const { result } = renderHook(() => useCompile(), { wrapper: createWrapper() })

    result.current.mutate({ title: "Test", blocks: [] })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(submitCompile).toHaveBeenCalledWith("Test", [], undefined, undefined, undefined)
    expect(result.current.data).toEqual(MOCK_RESULT)
    expect(useCompileStore.getState().lastCompileRevision).toBe(0)
  })

  it("rejects a result superseded by a newer compile", async () => {
    let resolveFirst!: (value: typeof MOCK_RESULT) => void
    vi.mocked(submitCompile)
      .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve }))
      .mockResolvedValueOnce(MOCK_RESULT)
    const { result } = renderHook(() => useCompile(), { wrapper: createWrapper() })

    const first = result.current.mutateAsync({ title: "Old", blocks: [] })
    await waitFor(() => expect(useCompileStore.getState().activeCompileRunId).not.toBeNull())
    const second = result.current.mutateAsync({ title: "New", blocks: [] })
    await expect(second).resolves.toEqual(MOCK_RESULT)
    resolveFirst(MOCK_RESULT)
    await expect(first).rejects.toMatchObject({ name: "AbortError" })
  })

  it("rejects a result when the document changes during compilation", async () => {
    let resolveCompile!: (value: typeof MOCK_RESULT) => void
    vi.mocked(submitCompile).mockImplementationOnce(() => new Promise((resolve) => { resolveCompile = resolve }))
    const { result } = renderHook(() => useCompile(), { wrapper: createWrapper() })

    const pending = result.current.mutateAsync({ title: "Old", blocks: [] })
    await waitFor(() => expect(useCompileStore.getState().activeCompileRunId).not.toBeNull())
    useDraftStore.getState().setTitle("Edited")
    resolveCompile(MOCK_RESULT)

    await expect(pending).rejects.toMatchObject({ name: "AbortError" })
    expect(useCompileStore.getState().lastCompileRevision).toBeNull()
  })

  it("passes pdfOptions to submitCompile", async () => {
    vi.mocked(submitCompile).mockResolvedValue(MOCK_RESULT)
    const { result } = renderHook(() => useCompile(), { wrapper: createWrapper() })

    result.current.mutate({ title: "T", blocks: [], pdfOptions: { margin: "compact" } as any })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(submitCompile).toHaveBeenCalledWith("T", [], { margin: "compact" }, undefined, undefined)
  })

  it("passes signal to submitCompile", async () => {
    const controller = new AbortController()
    vi.mocked(submitCompile).mockResolvedValue(MOCK_RESULT)
    const { result } = renderHook(() => useCompile(), { wrapper: createWrapper() })

    result.current.mutate({ title: "T", blocks: [], signal: controller.signal })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(submitCompile).toHaveBeenCalledWith("T", [], undefined, undefined, controller.signal)
  })

  it("wraps generic errors in CompileError", async () => {
    vi.mocked(submitCompile).mockRejectedValue(new Error("compile failed"))
    const { result } = renderHook(() => useCompile(), { wrapper: createWrapper() })

    result.current.mutate({ title: "T", blocks: [] })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.error).toBeDefined()
    expect((result.current.error as Error).message).toBe("compile failed")
    expect(reportCompileError).toHaveBeenCalledWith(expect.objectContaining({ message: "compile failed" }))
  })

  it("preserves CompileError without re-wrapping", async () => {
    const { CompileError } = await import("./typst")
    const compileErr = new CompileError("Typst error")
    vi.mocked(submitCompile).mockRejectedValue(compileErr)
    const { result } = renderHook(() => useCompile(), { wrapper: createWrapper() })

    result.current.mutate({ title: "T", blocks: [] })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.error).toBe(compileErr)
    expect(reportCompileError).toHaveBeenCalledWith(compileErr)
  })

  it("propagates AbortError without wrapping", async () => {
    vi.mocked(submitCompile).mockRejectedValue(new DOMException("Aborted", "AbortError"))
    const { result } = renderHook(() => useCompile(), { wrapper: createWrapper() })

    result.current.mutate({ title: "T", blocks: [] })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect((result.current.error as DOMException).name).toBe("AbortError")
    expect(reportCompileError).not.toHaveBeenCalled()
    expect(useCompileStore.getState().lastCompileRevision).toBeNull()
  })

  it("handles unknown error type", async () => {
    vi.mocked(submitCompile).mockRejectedValue("string error")
    const { result } = renderHook(() => useCompile(), { wrapper: createWrapper() })

    result.current.mutate({ title: "T", blocks: [] })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect((result.current.error as Error).message).toBe("Unknown compilation error")
    expect(reportCompileError).toHaveBeenCalledWith(expect.objectContaining({ message: "Unknown compilation error" }))
  })

  it("handles null error", async () => {
    vi.mocked(submitCompile).mockRejectedValue(null)
    const { result } = renderHook(() => useCompile(), { wrapper: createWrapper() })

    result.current.mutate({ title: "T", blocks: [] })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect((result.current.error as Error).message).toBe("Unknown compilation error")
    expect(reportCompileError).toHaveBeenCalledWith(expect.objectContaining({ message: "Unknown compilation error" }))
  })
})

describe("useExportDocx", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("calls submitDocxExport on mutation", async () => {
    vi.mocked(submitDocxExport).mockResolvedValue(new Blob(["docx"]))
    const { result } = renderHook(() => useExportDocx(), { wrapper: createWrapper() })

    result.current.mutate({ title: "Doc", blocks: [] })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(submitDocxExport).toHaveBeenCalledWith("Doc", [], undefined)
  })

  it("propagates errors from submitDocxExport", async () => {
    const testError = new Error("export failed")
    vi.mocked(submitDocxExport).mockRejectedValue(testError)
    const { result } = renderHook(() => useExportDocx(), { wrapper: createWrapper() })

    result.current.mutate({ title: "T", blocks: [] })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.error).toBe(testError)
  })
})
