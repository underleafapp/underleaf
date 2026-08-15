import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"

const { mockCompiler, mockTypst } = vi.hoisted(() => {
  const mc = {
    reset: vi.fn().mockResolvedValue(undefined),
    addSource: vi.fn().mockResolvedValue(undefined),
    mapShadow: vi.fn().mockResolvedValue(undefined),
    compile: vi.fn(),
  }
  return {
    mockCompiler: mc,
    mockTypst: {
      setCompilerInitOptions: vi.fn(),
      getCompiler: vi.fn().mockResolvedValue(mc),
      use: vi.fn(),
    },
  }
})

vi.mock("@myriaddreamin/typst.ts/contrib/snippet", () => ({
  $typst: mockTypst,
  TypstSnippet: { preloadFonts: vi.fn(() => vi.fn()) },
}))

vi.mock("@myriaddreamin/typst.ts/compiler", () => ({
  CompileFormatEnum: { pdf: "pdf" },
}))

vi.mock("@/lib/templates/markdown", () => ({
  convertLatexToTypstMath: vi.fn((eq: string) => eq),
}))

vi.mock("@/lib/client-logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn() },
}))

const SUCCESS_RESULT = {
  diagnostics: [],
  result: new Uint8Array([1, 2, 3]),
}

let compileToPdf: typeof import("./typst")["compileToPdf"]
let compileEquationPreview: typeof import("./typst")["compileEquationPreview"]
let CompileErrorCls: typeof import("./typst")["CompileError"]
let warmTypst: typeof import("./typst")["warmTypst"]

beforeEach(async () => {
  vi.clearAllMocks()
  vi.resetModules()
  mockCompiler.compile.mockResolvedValue(SUCCESS_RESULT)
  const mod = await import("./typst")
  compileToPdf = mod.compileToPdf
  compileEquationPreview = mod.compileEquationPreview
  CompileErrorCls = mod.CompileError
  warmTypst = mod.warmTypst
})

afterEach(() => {
  vi.useRealTimers()
})

describe("CompileError", () => {
  it("has correct name and message", () => {
    const err = new CompileErrorCls("test error", { details: "details" })
    expect(err.name).toBe("CompileError")
    expect(err.message).toBe("test error")
    expect(err.details).toBe("details")
  })

  it("works without details", () => {
    const err = new CompileErrorCls("simple error")
    expect(err.details).toBeUndefined()
  })

  it("defaults kind to internal", () => {
    const err = new CompileErrorCls("simple error")
    expect(err.kind).toBe("internal")
  })

  it("accepts an explicit kind", () => {
    const err = new CompileErrorCls("simple error", { kind: "timeout" })
    expect(err.kind).toBe("timeout")
  })
})

describe("compileToPdf", () => {
  it("returns CompileResult on successful compilation", async () => {
    const result = await compileToPdf("#test")

    expect(result.pdf).toEqual(new Uint8Array([1, 2, 3]))
    expect(result.diagnostics).toEqual([])
    expect(result.elapsedMs).toBeGreaterThanOrEqual(0)
  })

  it("passes warnings diagnostics through without throwing", async () => {
    mockCompiler.compile.mockResolvedValueOnce({
      diagnostics: [
        { severity: "warning", message: "Unused variable", range: "5:1-5:10" },
        { severity: "info", message: "Compilation finished" },
      ],
      result: new Uint8Array([4, 5, 6]),
    })

    const result = await compileToPdf("#test")

    expect(result.pdf).toEqual(new Uint8Array([4, 5, 6]))
    expect(result.diagnostics).toHaveLength(2)
  })

  it("calls compiler.addSource with the typst source", async () => {
    await compileToPdf("= Hello\nWorld")

    expect(mockCompiler.addSource).toHaveBeenCalledWith(
      expect.stringContaining(".typ"),
      "= Hello\nWorld",
    )
  })

  it("calls compiler.compile with correct options", async () => {
    await compileToPdf("#test")

    expect(mockCompiler.compile).toHaveBeenCalledWith({
      mainFilePath: expect.stringContaining(".typ"),
      format: "pdf",
      diagnostics: "full",
    })
  })

  it("resets compiler before compilation", async () => {
    await compileToPdf("#test")

    expect(mockCompiler.reset).toHaveBeenCalled()
  })

  it("resets before addSource", async () => {
    await compileToPdf("#test")

    expect(mockCompiler.reset).toHaveBeenCalledBefore(mockCompiler.addSource)
  })

  describe("error diagnostics", () => {
    it("throws CompileError when Typst returns error diagnostics", async () => {
      mockCompiler.compile.mockResolvedValueOnce({
        diagnostics: [
          { severity: "error", message: "expected semicolon", range: "3:5-3:10" },
        ],
        result: new Uint8Array([]),
      })

      const err = await compileToPdf("#test").catch((e) => e)

      expect(err).toBeInstanceOf(CompileErrorCls)
      expect(err.message).toBe("Typst compilation failed")
      expect(err.details).toContain("expected semicolon")
      expect(err.details).toContain("(3:5-3:10)")
      expect(err.kind).toBe("typst")
    })

    it("attaches diagnostics and elapsedMs to the error", async () => {
      const errorDiag = { severity: "error" as const, message: "syntax error" }
      mockCompiler.compile.mockResolvedValueOnce({
        diagnostics: [errorDiag],
        result: new Uint8Array([]),
      })

      const err = await compileToPdf("#test").catch((e) => e)

      expect(err.diagnostics).toEqual([errorDiag])
      expect(err.elapsedMs).toBeGreaterThanOrEqual(0)
    })

    it("formats error with package prefix", async () => {
      mockCompiler.compile.mockResolvedValueOnce({
        diagnostics: [
          { severity: "error", message: "undefined variable", package: "mypkg" },
        ],
        result: new Uint8Array([]),
      })

      const err = await compileToPdf("#test").catch((e) => e)

      expect(err.details).toContain("[mypkg] undefined variable")
    })

    it("omits package prefix for none-type package", async () => {
      mockCompiler.compile.mockResolvedValueOnce({
        diagnostics: [
          { severity: "error", message: "type error", package: "none" },
        ],
        result: new Uint8Array([]),
      })

      const err = await compileToPdf("#test").catch((e) => e)

      expect(err.details).toBe("type error")
    })

    it("joins multiple error diagnostics with newlines", async () => {
      mockCompiler.compile.mockResolvedValueOnce({
        diagnostics: [
          { severity: "error", message: "first error" },
          { severity: "error", message: "second error" },
          { severity: "warning", message: "just a warning" },
          { severity: "error", message: "third error" },
        ],
        result: new Uint8Array([]),
      })

      const err = await compileToPdf("#test").catch((e) => e)

      expect(err.details).toBe("first error\nsecond error\nthird error")
    })

    it("does not include range when range is absent", async () => {
      mockCompiler.compile.mockResolvedValueOnce({
        diagnostics: [
          { severity: "error", message: "no location info" },
        ],
        result: new Uint8Array([]),
      })

      const err = await compileToPdf("#test").catch((e) => e)

      expect(err.details).toBe("no location info")
      expect(err.details).not.toContain("(")
    })
  })

  describe("timeout", () => {
    it("rejects with CompileError after 30 seconds", async () => {
      let fireTimeout: () => void
      vi.spyOn(globalThis, "setTimeout").mockImplementation(((cb: () => void, _ms: number) => {
        fireTimeout = cb
        return 0 as unknown as ReturnType<typeof setTimeout>
      }) as typeof setTimeout)

      mockCompiler.compile.mockReturnValue(new Promise(() => {}))

      const promise = compileToPdf("#test")

      await vi.waitFor(() => {
        expect(fireTimeout).toBeDefined()
      })

      fireTimeout!()

      const err = await promise.catch((e) => e)
      expect(err).toBeInstanceOf(CompileErrorCls)
      expect(err.message).toMatch(/timed out/i)
      expect(err.kind).toBe("timeout")
    })
  })

  describe("abort", () => {
    it("rejects immediately when signal is already aborted", async () => {
      const controller = new AbortController()
      controller.abort()

      const promise = compileToPdf("#test", undefined, controller.signal)

      const err = await promise.catch((e) => e)
      expect(err).toBeInstanceOf(DOMException)
      expect(err.name).toBe("AbortError")
    })

    it("rejects with AbortError when aborted during compilation", async () => {
      const controller = new AbortController()
      mockCompiler.compile.mockReturnValue(new Promise(() => {}))

      const promise = compileToPdf("#test", undefined, controller.signal)

      await vi.waitFor(() => {
        expect(mockCompiler.compile).toHaveBeenCalled()
      })

      controller.abort()

      const err = await promise.catch((e) => e)
      expect(err).toBeInstanceOf(DOMException)
      expect(err.name).toBe("AbortError")
    })
  })

  describe("empty output", () => {
    it("throws CompileError when result is null", async () => {
      mockCompiler.compile.mockResolvedValueOnce({})

      const err = await compileToPdf("#test").catch((e) => e)

      expect(err).toBeInstanceOf(CompileErrorCls)
      expect(err.message).toBe("Compilation produced no output")
      expect(err.kind).toBe("no-output")
    })

    it("throws CompileError when result.result is empty Uint8Array", async () => {
      mockCompiler.compile.mockResolvedValueOnce({
        result: new Uint8Array(0),
      })

      const err = await compileToPdf("#test").catch((e) => e)

      expect(err).toBeInstanceOf(CompileErrorCls)
      expect(err.message).toBe("Compilation produced no output")
      expect(err.kind).toBe("no-output")
    })
  })

  describe("unexpected errors", () => {
    it("wraps JS Error in CompileError", async () => {
      mockCompiler.compile.mockRejectedValue(new Error("internal compiler error"))

      const err = await compileToPdf("#test").catch((e) => e)

      expect(err).toBeInstanceOf(CompileErrorCls)
      expect(err.message).toBe("internal compiler error")
      expect(err.details).toBeDefined()
      expect(err.kind).toBe("internal")
    })

    it("wraps non-Error thrown value in CompileError", async () => {
      mockCompiler.compile.mockRejectedValue("string error message")

      const err = await compileToPdf("#test").catch((e) => e)

      expect(err).toBeInstanceOf(CompileErrorCls)
      expect(err.message).toBe("string error message")
    })

    it("propagates existing CompileError with diagnostics and elapsedMs", async () => {
      const raw = new CompileErrorCls("bare")
      mockCompiler.compile.mockRejectedValue(raw)

      const err = await compileToPdf("#test").catch((e) => e)

      expect(err).toBe(raw)
      expect(err.diagnostics).toEqual([])
      expect(err.elapsedMs).toBeGreaterThanOrEqual(0)
    })
  })

  describe("images", () => {
    function mockFile(name: string, bufferSize = 1) {
      return { name, arrayBuffer: () => Promise.resolve(new ArrayBuffer(bufferSize)) } as File
    }

    it("maps image shadow files", async () => {
      const img = { id: "my-img", file: mockFile("photo.png") }
      await compileToPdf("#test", [img])

      expect(mockCompiler.mapShadow).toHaveBeenCalledWith(
        "/images/my-img.png",
        expect.any(Uint8Array),
      )
    })

    it("warns and skips images with empty buffer", async () => {
      const { logger } = await import("@/lib/client-logger")
      const img = { id: "empty", file: mockFile("blank.png", 0) }
      await compileToPdf("#test", [img])

      expect(logger.warn).toHaveBeenCalledWith(
        "Image buffer is empty, skipping",
        expect.objectContaining({ id: "empty" }),
      )
      expect(mockCompiler.mapShadow).not.toHaveBeenCalled()
    })

    it("calls mapShadow for each image", async () => {
      const images = [
        { id: "img1", file: mockFile("a.png") },
        { id: "img2", file: mockFile("b.png") },
      ]
      await compileToPdf("#test", images)

      expect(mockCompiler.mapShadow).toHaveBeenCalledTimes(2)
    })

    it("derives extension from image file name", async () => {
      const img = { id: "x", file: mockFile("chart.jpeg") }
      await compileToPdf("#test", [img])

      expect(mockCompiler.mapShadow).toHaveBeenCalledWith(
        "/images/x.jpeg",
        expect.any(Uint8Array),
      )
    })

    it("uses filename as extension when file has no dot", async () => {
      const img = { id: "y", file: mockFile("noext") }
      await compileToPdf("#test", [img])

      expect(mockCompiler.mapShadow).toHaveBeenCalledWith(
        "/images/y.noext",
        expect.any(Uint8Array),
      )
    })

    it("defaults to png extension when filename ends with a dot", async () => {
      const img = { id: "z", file: mockFile("image.") }
      await compileToPdf("#test", [img])

      expect(mockCompiler.mapShadow).toHaveBeenCalledWith(
        "/images/z.png",
        expect.any(Uint8Array),
      )
    })
  })

  describe("init failure and retry", () => {
    it("retries init when first attempt fails", async () => {
      mockTypst.getCompiler
        .mockRejectedValueOnce(new Error("WASM load failed"))

      const firstErr = await compileToPdf("#test").catch((e) => e)
      expect(firstErr.message).toContain("WASM load failed")

      mockTypst.getCompiler.mockResolvedValue(mockCompiler)

      const result = await compileToPdf("#test")
      expect(result.pdf).toBeInstanceOf(Uint8Array)
    })
  })
})

describe("compileEquationPreview", () => {
  it("compiles a block equation with display math delimiters", async () => {
    mockCompiler.compile.mockResolvedValueOnce(SUCCESS_RESULT)

    const result = await compileEquationPreview("x^2 + y^2 = 1", true)

    expect(result).toEqual(new Uint8Array([1, 2, 3]))
    expect(mockCompiler.addSource).toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining("$ x^2 + y^2 = 1 $"),
    )
  })

  it("compiles an inline equation with inline math delimiters", async () => {
    mockCompiler.compile.mockResolvedValueOnce(SUCCESS_RESULT)

    await compileEquationPreview("E = mc^2", false)

    expect(mockCompiler.addSource).toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining("$E = mc^2$"),
    )
  })

  it("sets page dimensions for equation preview", async () => {
    mockCompiler.compile.mockResolvedValueOnce(SUCCESS_RESULT)

    await compileEquationPreview("a + b", true)

    expect(mockCompiler.addSource).toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining("#set page(width: 400pt, height: 120pt, margin: 12pt)"),
    )
  })

  it("throws on empty equation", async () => {
    await expect(compileEquationPreview("", true)).rejects.toThrow("Empty equation")
  })

  it("throws on whitespace-only equation", async () => {
    await expect(compileEquationPreview("   ", true)).rejects.toThrow("Empty equation")
  })
})

describe("compileToPdf edge cases", () => {
  it("handles very long source string", async () => {
    mockCompiler.compile.mockResolvedValueOnce(SUCCESS_RESULT)
    const longSource = "= Test\n" + "lorem ipsum\n".repeat(1000)
    const result = await compileToPdf(longSource)
    expect(result.pdf).toBeInstanceOf(Uint8Array)
  })

  it("handles many image mappings (50 images)", async () => {
    mockCompiler.compile.mockResolvedValueOnce(SUCCESS_RESULT)
    const images = Array.from({ length: 50 }, (_, i) => ({
      id: `img-${i}`,
      file: { name: `img-${i}.png`, arrayBuffer: () => Promise.resolve(new ArrayBuffer(100)) } as File,
    }))
    const result = await compileToPdf("#test", images)
    expect(mockCompiler.mapShadow).toHaveBeenCalledTimes(50)
    expect(result.pdf).toBeInstanceOf(Uint8Array)
  })

  it("handles images with svg extension", async () => {
    mockCompiler.compile.mockResolvedValueOnce(SUCCESS_RESULT)
    const img = { id: "svg1", file: { name: "drawing.svg", arrayBuffer: () => Promise.resolve(new ArrayBuffer(50)) } as File }
    await compileToPdf("#test", [img])
    expect(mockCompiler.mapShadow).toHaveBeenCalledWith("/images/svg1.svg", expect.any(Uint8Array))
  })

  it("handles empty images array", async () => {
    mockCompiler.compile.mockResolvedValueOnce(SUCCESS_RESULT)
    const result = await compileToPdf("#test", [])
    expect(result.pdf).toBeInstanceOf(Uint8Array)
  })

  it("handles compile with only whitespace source", async () => {
    mockCompiler.compile.mockResolvedValueOnce(SUCCESS_RESULT)
    const result = await compileToPdf("   \n  \n  ")
    expect(result.pdf).toBeInstanceOf(Uint8Array)
  })

  it("does not throw when image file has no arrayBuffer", async () => {
    mockCompiler.compile.mockResolvedValueOnce(SUCCESS_RESULT)
    const img = { id: "bad-img", file: null as unknown as File }
    const result = await compileToPdf("#test", [img])
    expect(result.pdf).toBeInstanceOf(Uint8Array)
  })

  it("logs warning when image mapping fails", async () => {
    mockCompiler.compile.mockResolvedValueOnce(SUCCESS_RESULT)
    const { logger } = await import("@/lib/client-logger")
    const img = { id: "fail-img", file: { name: "bad.png", arrayBuffer: () => Promise.reject(new Error("Corrupt")) } as unknown as File }
    await compileToPdf("#test", [img])
    expect(logger.warn).toHaveBeenCalled()
  })

  it("handles compilation that succeeds but result object is minimal", async () => {
    mockCompiler.compile.mockResolvedValueOnce({ diagnostics: [], result: new Uint8Array([1]) })
    const result = await compileToPdf("#test")
    expect(result.pdf).toEqual(new Uint8Array([1]))
  })
})

describe("compileEquationPreview edge cases", () => {
  it("handles equation with special characters", async () => {
    mockCompiler.compile.mockResolvedValueOnce(SUCCESS_RESULT)
    const result = await compileEquationPreview("\\alpha + \\beta^2", true)
    expect(result).toBeInstanceOf(Uint8Array)
  })

  it("handles very long equation", async () => {
    mockCompiler.compile.mockResolvedValueOnce(SUCCESS_RESULT)
    const longEq = "x + ".repeat(100) + "y"
    const result = await compileEquationPreview(longEq, true)
    expect(result).toBeInstanceOf(Uint8Array)
  })
})

describe("warmTypst", () => {
  it("schedules init via setTimeout fallback when requestIdleCallback unavailable", async () => {
    vi.useFakeTimers()

    warmTypst()

    expect(mockTypst.setCompilerInitOptions).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1000)

    expect(mockTypst.setCompilerInitOptions).toHaveBeenCalled()
  })

  it("triggers init on pointerover interaction", async () => {
    warmTypst()

    document.dispatchEvent(new Event("pointerover"))

    await vi.waitFor(() => {
      expect(mockTypst.setCompilerInitOptions).toHaveBeenCalled()
    })
  })

  it("triggers init on touchstart interaction", async () => {
    warmTypst()

    document.dispatchEvent(new Event("touchstart"))

    await vi.waitFor(() => {
      expect(mockTypst.setCompilerInitOptions).toHaveBeenCalled()
    })
  })

  it("removes interaction listeners after first trigger", async () => {
    warmTypst()

    document.dispatchEvent(new Event("pointerover"))

    await vi.waitFor(() => {
      expect(mockTypst.setCompilerInitOptions).toHaveBeenCalledTimes(1)
    })

    const callCount = mockTypst.setCompilerInitOptions.mock.calls.length

    document.dispatchEvent(new Event("pointerover"))

    expect(mockTypst.setCompilerInitOptions).toHaveBeenCalledTimes(callCount)
  })

  it("does not re-initialize if already ready", async () => {
    await compileToPdf("#test")

    mockTypst.setCompilerInitOptions.mockClear()

    warmTypst()

    expect(mockTypst.setCompilerInitOptions).not.toHaveBeenCalled()
  })
})
