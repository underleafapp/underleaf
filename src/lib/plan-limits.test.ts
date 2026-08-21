import { describe, expect, it } from "vitest"
import { normalizePlan, getBlockLimit, getImageLimit, getPdfImportLimits } from "./plan-limits"

describe("normalizePlan", () => {
  it("maps unknown or absent plans to anonymous", () => {
    expect(normalizePlan(undefined)).toBe("anonymous")
    expect(normalizePlan("")).toBe("anonymous")
    expect(normalizePlan("garbage")).toBe("anonymous")
    expect(normalizePlan("free")).toBe("free")
    expect(normalizePlan("pro")).toBe("pro")
    expect(normalizePlan("premium")).toBe("premium")
    expect(normalizePlan(" Premium ")).toBe("premium")
  })
})

describe("getBlockLimit", () => {
  it("caps free/pro/anonymous at 50 and premium at 500", () => {
    expect(getBlockLimit("free")).toBe(50)
    expect(getBlockLimit("pro")).toBe(50)
    expect(getBlockLimit("anonymous")).toBe(50)
    expect(getBlockLimit("premium")).toBe(500)
  })
})

describe("getImageLimit", () => {
  it("gives free 30, other non-premium plans 10, premium unlimited", () => {
    expect(getImageLimit("free")).toBe(30)
    expect(getImageLimit("pro")).toBe(10)
    expect(getImageLimit("anonymous")).toBe(10)
    expect(getImageLimit("premium")).toBe(Number.POSITIVE_INFINITY)
  })
})

describe("getPdfImportLimits", () => {
  it("mirrors the editor caps and is undefined for premium", () => {
    expect(getPdfImportLimits("free")).toEqual({ blockLimit: 50, imageLimit: 30 })
    expect(getPdfImportLimits("pro")).toEqual({ blockLimit: 50, imageLimit: 10 })
    expect(getPdfImportLimits("anonymous")).toEqual({ blockLimit: 50, imageLimit: 10 })
    expect(getPdfImportLimits("premium")).toBeUndefined()
    expect(getPdfImportLimits(" Premium ")).toBeUndefined()
  })
})
