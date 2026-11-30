import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const paginateFrame = vi.fn(async () => ({ pages: 1, pageOf: {}, labelOf: {}, passes: 1, stable: true }))
vi.mock("@underleaf/document-export/print/paginate-pass", () => ({ paginateFrame }))
vi.mock("./paged-bundle", () => ({ loadPagedBundle: async () => "/* paged.js */" }))
vi.mock("@/editor/export/media/media", () => ({ resolvePlateMedia: async () => ({ assetManifest: { byNodeId: new Map(), diagnostics: [] } }) }))
vi.mock("./print-fonts", () => ({ printFontCss: () => "" }))

const { printDocument, buildPrintView, PRINT_FRAME_SANDBOX } = await import("./print-view")

const value = [{ id: "a", type: "h1", children: [{ text: "One" }] }, { id: "t", type: "toc", children: [{ text: "" }] }]

describe("print view", () => {
  beforeEach(() => {
    paginateFrame.mockClear()
  })
  afterEach(() => {
    delete (window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__
    document.querySelectorAll("iframe").forEach((frame) => frame.remove())
  })

  it("lets only its own nonce run scripts", async () => {
    const view = await buildPrintView(value, { title: "Doc" })
    expect(view.nonce).toMatch(/^[0-9a-f]{32}$/)
    expect(view.html).toContain(`script-src 'nonce-${view.nonce}'`)
  })

  it("lays the page out with Paged.js before the browser prints it", async () => {
    const print = vi.fn()
    const created: HTMLIFrameElement[] = []
    paginateFrame.mockImplementationOnce(async (...args: unknown[]) => {
      const frame = args[0] as HTMLIFrameElement
      created.push(frame)
      Object.defineProperty(frame, "contentWindow", { value: { print }, configurable: true })
      return { pages: 2, pageOf: {}, labelOf: {}, passes: 2, stable: true }
    })
    await printDocument(value, { title: "Doc" })
    expect(paginateFrame).toHaveBeenCalledTimes(1)
    const [frame, html, bundle, options] = paginateFrame.mock.calls[0] as unknown as [HTMLIFrameElement, string, string, { nonce: string }]
    expect(frame.getAttribute("sandbox")).toBe(PRINT_FRAME_SANDBOX)
    expect(frame.isConnected).toBe(true)
    expect(bundle).toBe("/* paged.js */")
    expect(html).toContain(`'nonce-${options.nonce}'`)
    expect(html).toContain('data-page-of="block-a"')
    expect(print).toHaveBeenCalledTimes(1)
  })

  it("hands the desktop app Paged.js along with the page", async () => {
    const print = vi.fn(async () => undefined)
    ;(window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__ = { version: 3, print }
    await printDocument(value, { title: "Doc" })
    expect(print).toHaveBeenCalledWith(expect.stringContaining('data-page-of="block-a"'), "Doc", "/* paged.js */")
    expect(paginateFrame).not.toHaveBeenCalled()
  })
})
