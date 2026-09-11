import { afterEach, beforeEach, vi } from "vitest"

const hoistedCompilerMocks = vi.hoisted(() => {
  const compiler = {
    reset: vi.fn().mockResolvedValue(undefined),
    resetShadow: vi.fn().mockResolvedValue(undefined),
    addSource: vi.fn().mockResolvedValue(undefined),
    mapShadow: vi.fn().mockResolvedValue(undefined),
    compile: vi.fn(),
  }
  return {
    mockCompiler: compiler,
    mockTypst: {
      setCompilerInitOptions: vi.fn(),
      getCompiler: vi.fn().mockResolvedValue(compiler),
      use: vi.fn(),
    },
  }
})
const { mockCompiler, mockTypst } = hoistedCompilerMocks
export { mockCompiler, mockTypst }

vi.mock("@myriaddreamin/typst.ts/contrib/snippet", () => ({
  $typst: mockTypst,
  TypstSnippet: { preloadFonts: vi.fn(() => vi.fn()) },
}))

vi.mock("@myriaddreamin/typst.ts/compiler", () => ({
  CompileFormatEnum: { pdf: "pdf" },
}))

vi.mock("@/lib/templates/markdown", () => ({
  convertLatexToTypstMath: vi.fn((equation: string) => equation),
}))

vi.mock("@/lib/client-logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn() },
}))

const hoistedAnalyticsMocks = vi.hoisted(() => ({
  mockAnalytics: { typstEngineReady: vi.fn(), firstCompile: vi.fn() },
}))
const { mockAnalytics } = hoistedAnalyticsMocks
export { mockAnalytics }

vi.mock("@/lib/analytics", () => ({
  Analytics: mockAnalytics,
}))

export const SUCCESS_RESULT = {
  diagnostics: [],
  result: new Uint8Array([1, 2, 3]),
}

export function okResponse(bodyBytes: Uint8Array = new Uint8Array([1, 2, 3, 4])) {
  return {
    ok: true,
    headers: { get: () => String(bodyBytes.byteLength) },
    body: null,
    arrayBuffer: async () => bodyBytes.buffer,
  }
}

export function mockFile(name: string, bufferSize = 1) {
  return { name, arrayBuffer: () => Promise.resolve(new ArrayBuffer(bufferSize)) } as File
}

export let compileToPdf!: typeof import("./typst") ["compileToPdf"]
export let compileEquationPreview!: typeof import("./typst") ["compileEquationPreview"]
export let CompileErrorCls!: typeof import("./typst") ["CompileError"]
export let WASM_URLS!: typeof import("./typst") ["WASM_URLS"]
export let WASM_CACHE_NAME!: typeof import("./typst") ["WASM_CACHE_NAME"]

export const timeoutSpy: { current: { mockRestore: () => void } | null } = { current: null }

export function installTypstTestLifecycle() {
  beforeEach(async () => {
    vi.clearAllMocks()
    vi.resetModules()
    timeoutSpy.current = null
    mockCompiler.compile.mockResolvedValue(SUCCESS_RESULT)
    vi.stubGlobal("fetch", vi.fn(async () => okResponse()))
    // The Cache Storage mock keeps a module-level map; clear it so tests that
    // fetched the engine (or pre-seeded the cache) never leak into each other.
    await caches.delete("typst-engine-cache-v1")
    const mod = await import("./typst")
    compileToPdf = mod.compileToPdf
    compileEquationPreview = mod.compileEquationPreview
    CompileErrorCls = mod.CompileError
    WASM_URLS = mod.WASM_URLS
    WASM_CACHE_NAME = mod.WASM_CACHE_NAME
  })

  afterEach(() => {
    timeoutSpy.current?.mockRestore()
    timeoutSpy.current = null
    vi.useRealTimers()
  })
}
