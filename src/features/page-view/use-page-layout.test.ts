import { act, renderHook } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { PlateEditor } from "platejs/react"
import type { EngineBlock } from "@/features/typst/protocol"
import { engineLayoutStore } from "@/features/typst/typst-layout"
import type { SheetGeometry } from "./sheet-css"
import { usePageLayout } from "./use-page-layout"

interface MockBlockBox {
  id: string
  top: number
  height: number
  reads: number
}

class MockResizeObserver {
  static instances: MockResizeObserver[] = []
  readonly observed = new Set<Element>()
  constructor(readonly callback: ResizeObserverCallback) {
    MockResizeObserver.instances.push(this)
  }
  observe(target: Element): void {
    this.observed.add(target)
    // Browser ResizeObserver delivers an initial entry shortly after observe().
    this.callback([{ target, contentRect: { width: 600, height: 800 } } as unknown as ResizeObserverEntry], this)
  }
  unobserve(target: Element): void {
    this.observed.delete(target)
  }
  disconnect(): void {
    this.observed.clear()
  }
}

describe("usePageLayout incremental reads and ResizeObserver suppression", () => {
  beforeEach(() => {
    MockResizeObserver.instances = []
    vi.stubGlobal("ResizeObserver", MockResizeObserver)
  })

  it("measures only dirty and immediate neighbor blocks when one block changes", () => {
    const sheet = document.createElement("div")
    Object.defineProperty(sheet, "clientWidth", { value: 600, configurable: true })
    sheet.getBoundingClientRect = () => new DOMRect(0, 0, 600, 1200)
    const root = document.createElement("div")
    root.setAttribute("data-slate-editor", "true")
    sheet.appendChild(root)

    const nodes = Array.from({ length: 8 }, (_, index) => ({
      id: `b${index}`,
      type: "p",
      children: [{ text: `Paragraph ${index}` }],
    }))
    const boxes: MockBlockBox[] = nodes.map((node, index) => ({
      id: node.id,
      top: 50 + index * 40,
      height: 30,
      reads: 0,
    }))

    const inners: HTMLElement[] = []
    for (const box of boxes) {
      const outer = document.createElement("div")
      const inner = document.createElement("div")
      inner.setAttribute("data-slate-node", "element")
      inner.dataset.blockId = box.id
      inner.textContent = box.id
      inner.getBoundingClientRect = () => {
        box.reads += 1
        return new DOMRect(0, box.top, 500, box.height)
      }
      outer.appendChild(inner)
      root.appendChild(outer)
      inners.push(inner)
    }

    const queued: FrameRequestCallback[] = []
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      queued.push(cb)
      return queued.length
    })
    vi.stubGlobal("cancelAnimationFrame", () => {})

    const flushFrames = () => {
      let guard = 0
      while (queued.length > 0 && guard < 10) {
        guard += 1
        const batch = queued.splice(0, queued.length)
        for (const cb of batch) cb(performance.now())
      }
    }

    const editor = { children: nodes } as unknown as PlateEditor
    const geometry: SheetGeometry = {
      widthPx: 600,
      heightPx: 1100,
      marginPx: 50,
      contentHeightPx: 1000,
      jumpPx: 200,
      periodPx: 1120,
    }
    const sheetRef = { current: sheet }
    const { unmount } = renderHook(() =>
      usePageLayout({
        editor,
        sheetRef,
        geometry,
        zoom: 1,
        chapterBreaks: false,
        revision: "r1",
      }),
    )

    // Initial pass measures every block once; initial ResizeObserver observations were suppressed.
    act(() => flushFrames())
    expect(boxes.every((box) => box.reads === 1)).toBe(true)
    expect(queued).toHaveLength(0)

    // Simulate an edit to block b3 and an incremental Typst layout update shifting only downstream pages.
    for (const box of boxes) box.reads = 0
    const nextNodes = [...nodes]
    nextNodes[3] = { id: "b3", type: "p", children: [{ text: "Edited paragraph 3" }] }
    editor.children = nextNodes as typeof editor.children
    boxes[3]!.height = 45

    const engineNodes = new Map<string, unknown>(nextNodes.map((n) => [n.id, n]))
    const byId = new Map<string, EngineBlock>(
      nextNodes.map((n, index) => [
        n.id,
        { id: n.id, page: index >= 4 ? 2 : 1, top: 50, endPage: 1, bottom: 80, lines: [] },
      ]),
    )
    act(() => {
      engineLayoutStore(editor).setState({
        map: { pageCount: 2, pageWidth: 595, pageHeight: 842, blocks: Array.from(byId.values()), diagnostics: [] },
        nodes: engineNodes,
        order: nextNodes.map((n) => n.id),
        ms: 2,
        byId,
      })
      flushFrames()
    })

    // Only b2 (previousBottom lookup), b3 (edited node), and b4 (changed previous neighbor) were read.
    // b0, b1, b5, b6, b7 had 0 DOM bounding-box reads!
    expect(boxes.map((box) => box.reads)).toEqual([0, 0, 1, 1, 1, 0, 0, 0])

    // Unchanging width on sheet ResizeObserver does not trigger a re-read.
    for (const box of boxes) box.reads = 0
    const ro = MockResizeObserver.instances[0]!
    act(() => {
      ro.callback([{ target: sheet, contentRect: { width: 600, height: 1400 } } as unknown as ResizeObserverEntry], ro)
      flushFrames()
    })
    expect(boxes.every((box) => box.reads === 0)).toBe(true)

    unmount()
  })
})
