import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"

const { mockCompiler, mockTypst } = vi.hoisted(() => {
  const mc = {
    reset: vi.fn().mockResolvedValue(undefined),
    resetShadow: vi.fn().mockResolvedValue(undefined),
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

const { mockAnalytics } = vi.hoisted(() => ({
  mockAnalytics: { typstEngineReady: vi.fn(), firstCompile: vi.fn() },
}))

vi.mock("@/lib/analytics", () => ({
  Analytics: mockAnalytics,
}))

const SUCCESS_RESULT = {
  diagnostics: [],
  result: new Uint8Array([1, 2, 3]),
}

function okResponse(bodyBytes: Uint8Array = new Uint8Array([1, 2, 3, 4])) {
  return {
    ok: true,
    headers: { get: () => String(bodyBytes.byteLength) },
    body: null,
    arrayBuffer: async () => bodyBytes.buffer,
  }
}

let compileToPdf: typeof import("./typst")["compileToPdf"]
let compileEquationPreview: typeof import("./typst")["compileEquationPreview"]
let CompileErrorCls: typeof import("./typst")["CompileError"]
let warmTypst: typeof import("./typst")["warmTypst"]
let WASM_URLS: typeof import("./typst")["WASM_URLS"]
let WASM_CACHE_NAME: typeof import("./typst")["WASM_CACHE_NAME"]
let setTimeoutSpy: { mockRestore: () => void } | null = null

beforeEach(async () => {
  vi.clearAllMocks()
  vi.resetModules()
  setTimeoutSpy = null
  mockCompiler.compile.mockResolvedValue(SUCCESS_RESULT)
  vi.stubGlobal("fetch", vi.fn(async () => okResponse()))
  // The Cache Storage mock keeps a module-level map; clear it so tests that
  // fetched the engine (or pre-seeded the cache) never leak into each other.
  await caches.delete("typst-engine-cache-v1")
  const mod = await import("./typst")
  compileToPdf = mod.compileToPdf
  compileEquationPreview = mod.compileEquationPreview
  CompileErrorCls = mod.CompileError
  warmTypst = mod.warmTypst
  WASM_URLS = mod.WASM_URLS
  WASM_CACHE_NAME = mod.WASM_CACHE_NAME
})

afterEach(() => {
  setTimeoutSpy?.mockRestore()
  setTimeoutSpy = null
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
      // Warm the engine first so the only timer in play is the compile
      // timeout (a cold engine registers its own load budget timer).
      await compileToPdf("#warmup")

      let fireTimeout: () => void
      setTimeoutSpy = vi.spyOn(globalThis, "setTimeout").mockImplementation(((cb: () => void, _ms: number) => {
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

  describe("serialization", () => {
    it("queues a second compile until the first settles", async () => {
      let resolveFirst!: (v: unknown) => void
      mockCompiler.compile.mockImplementationOnce(
        () => new Promise((res) => { resolveFirst = res }),
      )

      const first = compileToPdf("= first")
      await vi.waitFor(() => {
        expect(mockCompiler.compile).toHaveBeenCalledTimes(1)
      })

      const second = compileToPdf("= second")
      await Promise.resolve()
      await Promise.resolve()
      expect(mockCompiler.compile).toHaveBeenCalledTimes(1)

      resolveFirst(SUCCESS_RESULT)
      const firstResult = await first
      expect(firstResult.pdf).toEqual(new Uint8Array([1, 2, 3]))
      await expect(second).resolves.toBeDefined()
      expect(mockCompiler.compile).toHaveBeenCalledTimes(2)
      expect(mockCompiler.addSource).toHaveBeenLastCalledWith(
        expect.stringContaining(".typ"),
        "= second",
      )
    })

    it("runs the second compile after the first one fails", async () => {
      mockCompiler.compile.mockRejectedValueOnce(new Error("first boom"))

      const first = compileToPdf("= first")
      await expect(first).rejects.toThrow("first boom")

      mockCompiler.compile.mockResolvedValueOnce(SUCCESS_RESULT)
      const second = await compileToPdf("= second")
      expect(second.pdf).toEqual(new Uint8Array([1, 2, 3]))
      expect(mockCompiler.compile).toHaveBeenCalledTimes(2)
    })

    it("aborts a queued compile before it touches the compiler", async () => {
      let resolveFirst!: (v: unknown) => void
      mockCompiler.compile.mockImplementationOnce(
        () => new Promise((res) => { resolveFirst = res }),
      )

      const first = compileToPdf("= first")
      await vi.waitFor(() => {
        expect(mockCompiler.compile).toHaveBeenCalledTimes(1)
      })

      const controller = new AbortController()
      const second = compileToPdf("= second", undefined, controller.signal)
      controller.abort()

      // The queued compile can only observe the abort once the first compile
      // releases the lock.
      resolveFirst(SUCCESS_RESULT)
      await expect(first).resolves.toBeDefined()
      await expect(second).rejects.toMatchObject({ name: "AbortError" })
      expect(mockCompiler.compile).toHaveBeenCalledTimes(1)
    })

    it("aborts mid-image-mapping and never starts the compile", async () => {
      let releaseBuffer!: (b: ArrayBuffer) => void
      const img = {
        id: "x",
        file: {
          name: "a.png",
          arrayBuffer: () => new Promise<ArrayBuffer>((res) => { releaseBuffer = res }),
        } as File,
      }

      const controller = new AbortController()
      const promise = compileToPdf("#test", [img], controller.signal)
      await vi.waitFor(() => {
        expect(mockCompiler.addSource).toHaveBeenCalled()
      })

      controller.abort()
      releaseBuffer(new ArrayBuffer(4))

      await expect(promise).rejects.toMatchObject({ name: "AbortError" })
      expect(mockCompiler.compile).not.toHaveBeenCalled()
      expect(mockCompiler.mapShadow).not.toHaveBeenCalled()
    })

    it("waits for the previous compile to settle after an abort before starting the next", async () => {
      let resolveCompile!: (v: unknown) => void
      mockCompiler.compile.mockImplementationOnce(
        () => new Promise((res) => { resolveCompile = res }),
      )

      const controller = new AbortController()
      const first = compileToPdf("= first", undefined, controller.signal)
      await vi.waitFor(() => {
        expect(mockCompiler.compile).toHaveBeenCalledTimes(1)
      })

      controller.abort()
      await expect(first).rejects.toMatchObject({ name: "AbortError" })

      // The aborted compile's wasm promise is still pending, so the next
      // compile must not touch the compiler until it settles.
      mockCompiler.compile.mockResolvedValueOnce(SUCCESS_RESULT)
      const second = compileToPdf("= second")
      await Promise.resolve()
      await Promise.resolve()
      expect(mockCompiler.reset).toHaveBeenCalledTimes(1)

      resolveCompile(SUCCESS_RESULT)
      await expect(second).resolves.toBeDefined()
      expect(mockCompiler.reset).toHaveBeenCalledTimes(2)
    })
  })

  describe("shadow file cleanup", () => {
    it("clears leftover shadow files before each compile", async () => {
      await compileToPdf("#test")
      expect(mockCompiler.resetShadow).toHaveBeenCalledTimes(1)
      expect(mockCompiler.resetShadow.mock.invocationCallOrder[0]).toBeLessThan(
        mockCompiler.reset.mock.invocationCallOrder[0],
      )
    })

    it("clears shadow files mapped by the previous compile", async () => {
      const img = {
        id: "my-img",
        file: { name: "photo.png", arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) } as File,
      }
      await compileToPdf("#test", [img])
      expect(mockCompiler.mapShadow).toHaveBeenCalledTimes(1)

      await compileToPdf("#test")
      expect(mockCompiler.resetShadow).toHaveBeenCalledTimes(2)
      expect(mockCompiler.resetShadow.mock.invocationCallOrder[1]).toBeLessThan(
        mockCompiler.addSource.mock.invocationCallOrder[1],
      )
    })

    it("still compiles when shadow cleanup fails", async () => {
      const { logger } = await import("@/lib/client-logger")
      mockCompiler.resetShadow.mockRejectedValueOnce(new Error("shadow gone"))
      mockCompiler.compile.mockResolvedValueOnce(SUCCESS_RESULT)

      const result = await compileToPdf("#test")
      expect(result.pdf).toEqual(new Uint8Array([1, 2, 3]))
      expect(logger.warn).toHaveBeenCalledWith(
        "Failed to clear shadow files from a previous compile",
        expect.objectContaining({ error: "shadow gone" }),
      )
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
    it("wraps engine load failures as a friendly engine error and retries on the next compile", async () => {
      mockTypst.getCompiler
        .mockRejectedValueOnce(new Error("WASM load failed"))

      const firstErr = await compileToPdf("#test").catch((e) => e)
      expect(firstErr).toBeInstanceOf(CompileErrorCls)
      expect(firstErr.kind).toBe("engine")
      expect(firstErr.message).toBe("Couldn't load the PDF engine. Check your connection and try again.")
      expect(firstErr.details).toContain("WASM load failed")

      mockTypst.getCompiler.mockResolvedValue(mockCompiler)

      const result = await compileToPdf("#test")
      expect(result.pdf).toBeInstanceOf(Uint8Array)
    })
  })

  describe("engine loading", () => {
    it("rejects with a friendly engine error when the download fails", async () => {
      vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")))

      const err = await compileToPdf("#test").catch((e) => e)

      expect(err).toBeInstanceOf(CompileErrorCls)
      expect(err.kind).toBe("engine")
      expect(err.message).toBe("Couldn't load the PDF engine. Check your connection and try again.")
      expect(err.details).toBe("Failed to fetch")
    })

    it("tries the next CDN when the first fails", async () => {
      const fetchMock = vi.fn()
        .mockRejectedValueOnce(new TypeError("network down"))
        .mockResolvedValueOnce(okResponse())
      vi.stubGlobal("fetch", fetchMock)

      const result = await compileToPdf("#test")

      expect(result.pdf).toEqual(new Uint8Array([1, 2, 3]))
      expect(fetchMock).toHaveBeenCalledTimes(2)
      expect(fetchMock).toHaveBeenNthCalledWith(1, WASM_URLS[0])
      expect(fetchMock).toHaveBeenNthCalledWith(2, WASM_URLS[1])
    })

    it("serves cached engine bytes without touching the network", async () => {
      const fetchMock = vi.fn()
      vi.stubGlobal("fetch", fetchMock)
      const cache = (await caches.open(WASM_CACHE_NAME)) as unknown as {
        put: (url: string, value: unknown) => Promise<void>
      }
      await cache.put(WASM_URLS[0], { arrayBuffer: async () => new Uint8Array([9, 9, 9]).buffer })

      const result = await compileToPdf("#test")

      expect(result.pdf).toEqual(new Uint8Array([1, 2, 3]))
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it("rejects a stalled cold load within a bounded time while the download continues in the background", async () => {
      vi.useFakeTimers()
      let resolveFetch!: (v: unknown) => void
      vi.stubGlobal("fetch", vi.fn(() => new Promise((res) => { resolveFetch = res })))

      const promise = compileToPdf("#test")
      const errPromise = promise.catch((e) => e)
      await vi.advanceTimersByTimeAsync(60_000)
      const err = await errPromise

      expect(err).toBeInstanceOf(CompileErrorCls)
      expect(err.kind).toBe("engine")
      expect(err.message).toMatch(/still downloading/i)

      // The in-flight download lands after the compile gave up; the next
      // compile must succeed without waiting on another load timeout.
      resolveFetch(okResponse())
      await vi.advanceTimersByTimeAsync(0)
      const result = await compileToPdf("#test")
      expect(result.pdf).toEqual(new Uint8Array([1, 2, 3]))
    })

    it("mirrors download progress and status in the compile store", async () => {
      let resolveFirstRead!: (v: unknown) => void
      let resolveSecondRead!: (v: unknown) => void
      const fakeBody = {
        getReader: () => {
          let calls = 0
          return {
            read: () =>
              new Promise((res) => {
                if (calls++ === 0) resolveFirstRead = res
                else resolveSecondRead = res
              }),
          }
        },
      }
      vi.stubGlobal("fetch", vi.fn(async () => ({
        ok: true,
        headers: { get: () => "10" },
        body: fakeBody,
        arrayBuffer: async () => new Uint8Array([1]).buffer,
      })))
      const { useCompileStore } = await import("@/lib/compile-store")

      const promise = compileToPdf("#test")

      await vi.waitFor(() => {
        expect(useCompileStore.getState().engineStatus).toBe("loading")
      })
      // The stream read begins inside the engine loader; wait for it before
      // feeding a chunk.
      await vi.waitFor(() => {
        expect(typeof resolveFirstRead).toBe("function")
      })
      resolveFirstRead({ done: false, value: new Uint8Array([1, 2, 3]) })
      await vi.waitFor(() => {
        expect(useCompileStore.getState().engineProgress).toBe(0.3)
      })
      resolveSecondRead({ done: true, value: undefined })
      await promise

      expect(useCompileStore.getState().engineStatus).toBe("ready")
      expect(useCompileStore.getState().engineProgress).toBeNull()
    })

    it("reports engine-ready and first-compile telemetry", async () => {
      await compileToPdf("#test")
      await compileToPdf("#test")

      expect(mockAnalytics.typstEngineReady).toHaveBeenCalledTimes(1)
      expect(mockAnalytics.typstEngineReady).toHaveBeenCalledWith(
        expect.objectContaining({ durationMs: expect.any(Number), source: expect.any(String) }),
      )
      expect(mockAnalytics.firstCompile).toHaveBeenCalledTimes(1)
      expect(mockAnalytics.firstCompile).toHaveBeenCalledWith(
        expect.objectContaining({ initWaitMs: expect.any(Number), engineWasReady: false }),
      )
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
  it("can be imported in a worker without window or document", async () => {
    vi.stubGlobal("window", undefined)
    vi.stubGlobal("document", undefined)
    vi.resetModules()

    try {
      await expect(import("./typst")).resolves.toBeDefined()
    } finally {
      vi.unstubAllGlobals()
    }
  })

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

  it("triggers init on keydown interaction", async () => {
    warmTypst()

    document.dispatchEvent(new Event("keydown"))

    await vi.waitFor(() => {
      expect(mockTypst.setCompilerInitOptions).toHaveBeenCalled()
    })
  })

  it("triggers init on mousedown interaction", async () => {
    warmTypst()

    document.dispatchEvent(new Event("mousedown"))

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
