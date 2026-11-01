import { describe, it, expect, vi } from "vitest"
import {
  compileToPdf,
  mockCompiler,
  SUCCESS_RESULT,
  mockFile,
  installTypstTestLifecycle,
} from "./typst-test-harness"

installTypstTestLifecycle()

describe("compileToPdf", () => {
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

  describe("images", () => {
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

  describe("layout probes", () => {
    const world = { compile: vi.fn(), query: vi.fn() }
    const useQuery = (query: ReturnType<typeof vi.fn>) => {
      world.compile.mockClear()
      world.query = query
      Object.assign(mockCompiler, { runWithWorld: vi.fn(async (_options: unknown, callback: (world: unknown) => Promise<unknown>) => callback(world)) })
    }
    const PROBES = [{ block: "wide", marker: "overflow:equation", page: 2 }, { block: "fig", marker: "caption:start", page: 1 }, { block: "fig", marker: "caption:end", page: 2 }, "junk"]

    it("queries probes after a successful compile and maps them to block-scoped layout diagnostics", async () => {
      useQuery(vi.fn().mockResolvedValue(PROBES))
      const result = await compileToPdf('#ul-check-width("wide", "equation", $x$)')
      expect(world.compile).toHaveBeenCalled()
      expect(world.query).toHaveBeenCalledWith({ selector: "<underleaf-layout-probe>", field: "value" })
      expect(result.diagnostics).toEqual([
        expect.objectContaining({ severity: "warning", phase: "layout", blockId: "wide", message: expect.stringContaining("page 2") }),
        expect.objectContaining({ phase: "layout", blockId: "fig", message: expect.stringContaining("split across pages 1–2") }),
      ])
    })

    it("queries probes for sources whose only probe call is a table check", async () => {
      useQuery(vi.fn().mockResolvedValue([{ block: "tab", marker: "overflow:table", page: 1 }]))
      const result = await compileToPdf('#ul-check-table("tab", (([Supercalifragilistic],),), (0pt,))')
      expect(world.query).toHaveBeenCalled()
      expect(result.diagnostics).toEqual([expect.objectContaining({ blockId: "tab", message: expect.stringContaining('"table"') })])
    })

    it("skips the query when the source has no probe calls", async () => {
      useQuery(vi.fn())
      await compileToPdf("= plain")
      expect(world.query).not.toHaveBeenCalled()
    })

    it("never fails the compile when the query throws or returns junk", async () => {
      useQuery(vi.fn().mockRejectedValue(new Error("query unsupported")))
      await expect(compileToPdf('#ul-check-width("a", "b", [x])')).resolves.toMatchObject({ diagnostics: [] })
      useQuery(vi.fn().mockResolvedValue({ not: "an array" }))
      await expect(compileToPdf('#ul-check-width("a", "b", [x])')).resolves.toMatchObject({ diagnostics: [] })
    })
  })
})
