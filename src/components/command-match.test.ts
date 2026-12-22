import { describe, expect, it } from "vitest"
import { FOUND_PREFIX, matchCommand } from "./command-match"

describe("matchCommand", () => {
  it("matches the beginnings of words, in the name before the keywords", () => {
    expect(matchCommand("Bold", "bo")).toBeGreaterThan(matchCommand("Text weight", "bo", ["bold"]))
    expect(matchCommand("Bold", "bold")).toBe(1)
    expect(matchCommand("Insert table", "table")).toBeGreaterThan(0)
    expect(matchCommand("Zoom in", "in zo")).toBeGreaterThan(0)
  })

  it("does not match letters scattered over a name", () => {
    expect(matchCommand("Browse all documents", "bold")).toBe(0)
    expect(matchCommand("Bold", "bold table")).toBe(0)
  })

  it("keeps what another search found, after every action that matches", () => {
    expect(matchCommand(`${FOUND_PREFIX}b1`, "anything")).toBeGreaterThan(0)
    expect(matchCommand(`${FOUND_PREFIX}b1`, "anything")).toBeLessThan(matchCommand("Text weight", "bo", ["bold"]))
  })
})
