import { describe, expect, it } from "vitest"

import { sameDefinitionState } from "./footnote-definition-state"

const state = () => ({ isDuplicateDefinition: false, path: [41], referenceItems: [{ index: 0, label: "Intro" }] })

describe("sameDefinitionState", () => {
  it("treats a rebuilt but equal state as unchanged, so definitions skip re-rendering", () => {
    expect(sameDefinitionState(state(), state())).toBe(true)
  })

  it("sees a moved path, a new reference or a duplicate flag", () => {
    expect(sameDefinitionState(state(), { ...state(), path: [42] })).toBe(false)
    expect(sameDefinitionState(state(), { ...state(), referenceItems: [] })).toBe(false)
    expect(sameDefinitionState(state(), { ...state(), isDuplicateDefinition: true })).toBe(false)
  })
})
