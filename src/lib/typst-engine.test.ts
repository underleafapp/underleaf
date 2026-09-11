import { describe, it, expect, vi } from "vitest"
import {
  compileToPdf,
  mockAnalytics,
  mockCompiler,
  mockTypst,
  okResponse,
  WASM_CACHE_NAME,
  WASM_URLS,
  CompileErrorCls,
  SUCCESS_RESULT,
  installTypstTestLifecycle,
} from "./typst-test-harness"

installTypstTestLifecycle()

describe("compileToPdf", () => {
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
