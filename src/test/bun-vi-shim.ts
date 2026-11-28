import { vi } from "vitest"

// Bun 1.4 maps the "vitest" specifier onto its own runner, but a few vi APIs
// are still unimplemented there. This preload patches them onto the shared vi
// object so pilot files run identically under `bun test` and `vitest`.
// Remove once https://github.com/oven-sh/bun tracks parity.
const anyVi = vi as any

if (typeof anyVi.mocked !== "function") {
  // In vitest this is an identity helper for type inference.
  anyVi.mocked = <T extends (...args: any[]) => any>(fn: T): T => fn
}

if (typeof anyVi.stubGlobal !== "function") {
  const stubbed = new Map<string, unknown>()
  anyVi.stubGlobal = (name: string | number | symbol, value: unknown) => {
    const key = String(name)
    if (!stubbed.has(key)) stubbed.set(key, (globalThis as any)[key])
    ;(globalThis as any)[key] = value
    return anyVi
  }
  anyVi.unstubAllGlobals = () => {
    for (const [key, original] of stubbed) {
      if (original === undefined) delete (globalThis as any)[key]
      else (globalThis as any)[key] = original
    }
    stubbed.clear()
    return anyVi
  }
}

if (typeof anyVi.hoisted !== "function") {
  // Vitest hoists these above imports; bun evaluates in place. Equivalent as
  // long as the block only defines mocks (the pattern used in this repo).
  anyVi.hoisted = <T>(factory: () => T): T => factory()
}

if (typeof anyVi.waitFor !== "function") {
  // Poll until the callback stops throwing, mirroring vitest's vi.waitFor.
  anyVi.waitFor = async <T>(
    callback: () => T | Promise<T>,
    options?: { timeout?: number; interval?: number },
  ): Promise<T> => {
    const timeout = options?.timeout ?? 1000
    const interval = options?.interval ?? 50
    const start = Date.now()
    for (;;) {
      let result: T
      try {
        result = await callback()
      } catch {
        if (Date.now() - start >= timeout) throw new Error(`vi.waitFor: timed out after ${timeout}ms`)
        await new Promise((resolve) => setTimeout(resolve, interval))
        continue
      }
      return result
    }
  }
}
