import { describe, expect, it } from "vitest"
import { filterSlashCommands, groupSlashCommands } from "./slash-commands"

describe("slash commands", () => {
  it("returns the whole catalog in its canonical order for an empty query", () => {
    const items = filterSlashCommands("")
    expect(items[0].type).toBe("section")
    expect(items.at(-1)?.type).toBe("bibliography")
    expect(new Set(items.map((item) => item.type)).size).toBe(items.length)
  })

  it("ranks exact and prefix matches ahead of loose keyword matches", () => {
    expect(filterSlashCommands("code")[0].type).toBe("code")
    expect(filterSlashCommands("page")[0].type).toBe("pagebreak")
    expect(filterSlashCommands("photo")[0].type).toBe("image")
  })

  it("matches multi-word aliases case-insensitively", () => {
    expect(filterSlashCommands("NEW PAGE").map((item) => item.type)).toContain("pagebreak")
    expect(filterSlashCommands("Table of contents").map((item) => item.type)).toContain("toc")
  })

  it("returns no groups for a query with no matches", () => {
    expect(groupSlashCommands(filterSlashCommands("not-a-real-block"))).toEqual([])
  })
})
