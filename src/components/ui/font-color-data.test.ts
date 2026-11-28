import { describe, expect, it } from "vitest"

import {
  computeIsBrightColor,
  DEFAULT_COLORS,
  DEFAULT_CUSTOM_COLORS,
  isValidHexColor,
  normalizeColor,
} from "./font-color-data"
import { DEFAULT_COLORS as ToolbarColors } from "./font-color-toolbar-button"

describe("font color data", () => {
  it("keeps palette data separate while preserving the toolbar export contract", () => {
    expect(ToolbarColors).toBe(DEFAULT_COLORS)
    expect(DEFAULT_COLORS).toHaveLength(80)
    expect(DEFAULT_CUSTOM_COLORS).toHaveLength(5)
  })

  it("normalizes and validates toolbar colors", () => {
    expect(normalizeColor("#AbCdEf")).toBe("#abcdef")
    expect(isValidHexColor("#abcdef")).toBe(true)
    expect(isValidHexColor("rgb(0, 0, 0)")).toBe(false)
    expect(computeIsBrightColor("#ffffff")).toBe(true)
    expect(computeIsBrightColor("#000000")).toBe(false)
  })
})
