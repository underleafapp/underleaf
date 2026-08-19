import { describe, it, expect, beforeEach, vi, beforeAll } from "vitest"
import { useCompileStore } from "./compile-store"
import type { TypstDiagnostic } from "./typst"

beforeAll(() => {
  URL.createObjectURL = vi.fn().mockReturnValue("blob:mock")
  URL.revokeObjectURL = vi.fn()
})

beforeEach(() => {
  useCompileStore.getState().resetCompile()
  vi.clearAllMocks()
})

describe("compile-store", () => {
  it("initializes with default state", () => {
    const s = useCompileStore.getState()
    expect(s.pdfUrl).toBeNull()
    expect(s.compileKey).toBe(0)
    expect(s.error).toBeNull()
    expect(s.culprits).toBeNull()
    expect(s.compileDiagnostics).toEqual([])
    expect(s.compileElapsedMs).toBe(0)
    expect(s.isCompiling).toBe(false)
    expect(s.isAiFixing).toBe(false)
    expect(s.proposedFixes).toBeNull()
    expect(s.globalFixError).toBeNull()
    expect(s.activeCompileRevision).toBeNull()
    expect(s.activeCompileRunId).toBeNull()
    expect(s.lastCompileRevision).toBeNull()
  })

  it("setPdfBlob creates a blob URL", () => {
    useCompileStore.getState().setPdfBlob(new Uint8Array([1, 2, 3]))
    const url = useCompileStore.getState().pdfUrl
    expect(url).toBe("blob:mock")
  })

  it("clearPdfUrl clears the URL", () => {
    useCompileStore.getState().setPdfBlob(new Uint8Array([1, 2, 3]))
    expect(useCompileStore.getState().pdfUrl).toBe("blob:mock")
    useCompileStore.getState().clearPdfUrl()
    expect(useCompileStore.getState().pdfUrl).toBeNull()
  })

  it("keeps the two most recent blob URLs alive and revokes older ones", () => {
    const createObjectURL = vi.mocked(URL.createObjectURL)
    let n = 0
    createObjectURL.mockImplementation(() => `blob:mock-${++n}`)

    try {
      useCompileStore.getState().setPdfBlob(new Uint8Array([1]))
      useCompileStore.getState().setPdfBlob(new Uint8Array([2]))
      useCompileStore.getState().setPdfBlob(new Uint8Array([3]))

      expect(useCompileStore.getState().pdfUrl).toBe("blob:mock-3")
      expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:mock-1")
      expect(URL.revokeObjectURL).not.toHaveBeenCalledWith("blob:mock-2")
      expect(URL.revokeObjectURL).not.toHaveBeenCalledWith("blob:mock-3")
    } finally {
      createObjectURL.mockReturnValue("blob:mock")
    }
  })

  it("revokes every live URL on clearPdfUrl", () => {
    useCompileStore.getState().setPdfBlob(new Uint8Array([1]))
    useCompileStore.getState().setPdfBlob(new Uint8Array([2]))

    expect(URL.revokeObjectURL).not.toHaveBeenCalled()

    useCompileStore.getState().clearPdfUrl()

    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2)
    expect(useCompileStore.getState().pdfUrl).toBeNull()
  })

  it("revokes every live URL on resetCompile", () => {
    useCompileStore.getState().setPdfBlob(new Uint8Array([1]))
    useCompileStore.getState().setPdfBlob(new Uint8Array([2]))
    useCompileStore.getState().setPdfBlob(new Uint8Array([3]))

    useCompileStore.getState().resetCompile()

    // Two revokes from the retention cap (url 1) plus two from reset.
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(3)
    expect(useCompileStore.getState().pdfUrl).toBeNull()
  })

  it("incrementCompileKey increments by 1", () => {
    useCompileStore.getState().incrementCompileKey()
    expect(useCompileStore.getState().compileKey).toBe(1)
    useCompileStore.getState().incrementCompileKey()
    expect(useCompileStore.getState().compileKey).toBe(2)
  })

  it("setError updates error", () => {
    useCompileStore.getState().setError("something went wrong")
    expect(useCompileStore.getState().error).toBe("something went wrong")
    useCompileStore.getState().setError(null)
    expect(useCompileStore.getState().error).toBeNull()
  })

  it("setCulprits updates culprits", () => {
    const c = [{ blockId: "b1", blockType: "section", error: "missing field" }]
    useCompileStore.getState().setCulprits(c)
    expect(useCompileStore.getState().culprits).toEqual(c)
  })

  it("setCompileDiagnostics updates diagnostics", () => {
    const d: TypstDiagnostic[] = [{ severity: "error", message: "test error", range: "1:1-1:5", package: "none" }]
    useCompileStore.getState().setCompileDiagnostics(d)
    expect(useCompileStore.getState().compileDiagnostics).toEqual(d)
  })

  it("setCompileElapsedMs updates elapsed ms", () => {
    useCompileStore.getState().setCompileElapsedMs(150)
    expect(useCompileStore.getState().compileElapsedMs).toBe(150)
  })

  it("setIsCompiling updates compiling state", () => {
    useCompileStore.getState().setIsCompiling(true)
    expect(useCompileStore.getState().isCompiling).toBe(true)
    useCompileStore.getState().setIsCompiling(false)
    expect(useCompileStore.getState().isCompiling).toBe(false)
  })

  it("tracks completed and aborted compile revisions", () => {
    const completedRun = useCompileStore.getState().beginCompile(3)
    expect(useCompileStore.getState().activeCompileRevision).toBe(3)
    useCompileStore.getState().finishCompile(completedRun, 3)
    expect(useCompileStore.getState().activeCompileRevision).toBeNull()
    expect(useCompileStore.getState().lastCompileRevision).toBe(3)

    const abortedRun = useCompileStore.getState().beginCompile(4)
    useCompileStore.getState().finishCompile(abortedRun, 4, true)
    expect(useCompileStore.getState().lastCompileRevision).toBe(3)
  })

  it("does not let a superseded compile clear the active run", () => {
    const oldRun = useCompileStore.getState().beginCompile(2)
    const currentRun = useCompileStore.getState().beginCompile(2)
    useCompileStore.getState().finishCompile(oldRun, 2, true)
    expect(useCompileStore.getState().activeCompileRunId).toBe(currentRun)
    expect(useCompileStore.getState().activeCompileRevision).toBe(2)
  })

  it("setIsAiFixing updates AI fixing state", () => {
    useCompileStore.getState().setIsAiFixing(true)
    expect(useCompileStore.getState().isAiFixing).toBe(true)
  })

  it("setProposedFixes updates proposals", () => {
    const fixes = [{ blockId: "b1", updatedData: { heading: "New" }, explanation: "Update heading" }]
    useCompileStore.getState().setProposedFixes(fixes)
    expect(useCompileStore.getState().proposedFixes).toEqual(fixes)
  })

  it("setGlobalFixError updates global error", () => {
    useCompileStore.getState().setGlobalFixError("template error")
    expect(useCompileStore.getState().globalFixError).toBe("template error")
  })

  it("resetCompile resets all state", () => {
    useCompileStore.getState().setPdfBlob(new Uint8Array([1]))
    useCompileStore.getState().incrementCompileKey()
    useCompileStore.getState().setError("err")
    useCompileStore.getState().setIsCompiling(true)
    useCompileStore.getState().resetCompile()
    const s = useCompileStore.getState()
    expect(s.pdfUrl).toBeNull()
    expect(s.compileKey).toBe(0)
    expect(s.error).toBeNull()
    expect(s.isCompiling).toBe(false)
  })

  it("subscription fires on state change", () => {
    const callback = vi.fn()
    const unsub = useCompileStore.subscribe(() => { callback() })
    useCompileStore.getState().setError("test")
    expect(callback).toHaveBeenCalled()
    unsub()
  })
})
