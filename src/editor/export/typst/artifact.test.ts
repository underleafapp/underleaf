import { beforeEach, describe, expect, it, vi } from "vitest"
const mocks = vi.hoisted(() => ({ media: vi.fn(), prepare: vi.fn(), compile: vi.fn() }))
vi.mock("./media", () => ({ resolvePlateMedia: mocks.media }))
vi.mock("./worker-client", () => ({ prepareDocumentInWorker: mocks.prepare, compileInWorker: mocks.compile }))
import { buildDocumentArtifact, compilePreparedPlateToPdf, compilePlateToPdf } from "./compile"
import { useCompileStore } from "@/lib/compile-store"
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>((r) => { resolve = r }); return { promise, resolve } }
const mediaResult = () => ({ images: [], assetManifest: { byNodeId: new Map(), diagnostics: [], transferables: [] } })
const serialized = { source: "source", sourceMap: [], diagnostics: [] }
beforeEach(() => { vi.clearAllMocks(); mocks.prepare.mockResolvedValue(serialized); useCompileStore.getState().resetCompile() })
describe("compilation input and result ownership", () => {
  it("serializes the captured revision when Plate and publishing change during media fetch", async () => {
    const media = deferred<any>(); mocks.media.mockReturnValue(media.promise)
    const value = [{ id: "p", type: "p", children: [{ text: "Before" }] }]
    const options = { publishing: { fontSize: 11 } }
    const artifact = buildDocumentArtifact(value, options)
    value[0].children[0].text = "After"
    options.publishing.fontSize = 20
    media.resolve(mediaResult())
    await artifact
    expect(mocks.prepare.mock.calls[0][0][0].children[0].text).toBe("Before")
    expect(mocks.prepare.mock.calls[0][1].publishing.fontSize).toBe(11)
  })
  it("keeps compiling true while another independent compilation is pending", async () => {
    const first = deferred<any>(), second = deferred<any>()
    mocks.compile.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const artifact = { ...serialized, ...mediaResult() }
    const a = compilePreparedPlateToPdf(artifact), b = compilePreparedPlateToPdf(artifact)
    first.resolve({ pdf: new Uint8Array([1]), diagnostics: [{ message: "stale", severity: "warning" }], elapsedMs: 1 })
    await a
    expect(useCompileStore.getState().isCompiling).toBe(true)
    expect(useCompileStore.getState().compileDiagnostics).toEqual([])
    second.resolve({ pdf: new Uint8Array([2]), diagnostics: [], elapsedMs: 2 })
    await b
    expect(useCompileStore.getState()).toMatchObject({ isCompiling: false, compileElapsedMs: 2 })
  })
})


it("reports media preparation failures through the compile store", async () => {
  mocks.media.mockRejectedValueOnce(new Error("Image unavailable"))
  const promise = compilePlateToPdf([{ id: "p", type: "p", children: [{ text: "text" }] }])
  expect(useCompileStore.getState().isCompiling).toBe(true)
  await expect(promise).rejects.toThrow("Image unavailable")
  expect(useCompileStore.getState()).toMatchObject({ isCompiling: false, error: "Compilation failed. Please try again.", compileDiagnostics: [] })
})

it("keeps agent-only academic-profile notes out of the web editor's diagnostics", async () => {
  mocks.media.mockResolvedValue(mediaResult())
  mocks.prepare.mockResolvedValue({
    ...serialized,
    diagnostics: [
      { code: "academic-avoid", severity: "info", phase: "validation", blockId: "note", message: "callout blocks are outside the academic authoring profile" },
      { code: "equation-unconvertible", severity: "error", phase: "validation", blockId: "eq", message: "Equation LaTeX could not be converted" },
    ],
  })
  const artifact = await buildDocumentArtifact([{ id: "p", type: "p", children: [{ text: "text" }] }])
  expect(artifact.diagnostics.map((item) => item.code)).toEqual(["equation-unconvertible"])
})
