import { describe, it, expect, vi, beforeEach } from "vitest"
import { isTauri } from "./is-tauri"

beforeEach(() => {
  delete (window as any).__TAURI_INTERNALS__
})

describe("isTauri", () => {
  it("returns false when __TAURI_INTERNALS__ is not defined", () => {
    expect(isTauri()).toBe(false)
  })

  it("returns true when __TAURI_INTERNALS__ exists on window", () => {
    ;(window as any).__TAURI_INTERNALS__ = {}
    expect(isTauri()).toBe(true)
  })
})
