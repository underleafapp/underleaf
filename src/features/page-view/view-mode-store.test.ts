import { describe, expect, it } from "vitest"

import { continuousColumn } from '@/features/page-view/use-page-placement';
import { viewModeFromUrl } from "./view-mode-store"

describe("continuous view", () => {
  it("reads the view from the address, and nothing else", () => {
    expect(viewModeFromUrl("?key=abc&view=continuous")).toBe("continuous")
    expect(viewModeFromUrl("?view=pages")).toBe("pages")
    expect(viewModeFromUrl("?view=web")).toBeUndefined()
    expect(viewModeFromUrl("")).toBeUndefined()
  })

  it("keeps the paper's width and margins where they fit, and reflows edge to edge where they don't", () => {
    expect(continuousColumn(1200, 794, 96)).toEqual({ widthPx: 794, marginPx: 96, fluid: false })
    // Not measured yet: the paper, as in the page view.
    expect(continuousColumn(0, 794, 96)).toEqual({ widthPx: 794, marginPx: 96, fluid: false })
    const phone = continuousColumn(390, 794, 96)
    expect(phone).toEqual({ widthPx: 390, marginPx: 23, fluid: true })
    // Between the two the margins give way first, so the lines break where they did.
    expect(continuousColumn(700, 794, 96)).toEqual({ widthPx: 700, marginPx: 49, fluid: true })
    expect(continuousColumn(200, 794, 96).widthPx).toBe(240)
    expect(continuousColumn(700, 794, 30).marginPx).toBe(30)
  })
})
