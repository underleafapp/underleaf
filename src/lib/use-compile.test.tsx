import { describe, it, expect, vi, beforeEach } from "vitest"
import { renderHook, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { useCompile, useExportDocx } from "./use-compile"
import type { ReactNode } from "react"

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
  })

  it("calls submitCompile on mutation", async () => {
    vi.mocked(submitCompile).mockResolvedValue(MOCK_RESULT)
    const { result } = renderHook(() => useCompile(), { wrapper: createWrapper() })

    result.current.mutate({ title: "Test", blocks: [] })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(submitCompile).toHaveBeenCalledWith("Test", [], undefined, undefined, undefined)
    expect(result.current.data).toEqual(MOCK_RESULT)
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
