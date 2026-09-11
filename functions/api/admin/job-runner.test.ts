import { describe, expect, it } from "vitest"
import { boundedCursor, runAdminJob } from "./job-runner"

describe("admin job runner", () => {
  it("bounds opaque cursors before they reach a provider", () => {
    expect(boundedCursor("cursor", 8)).toBe("cursor")
    expect(boundedCursor("", 8)).toBeUndefined()
    expect(boundedCursor("toolong", 4)).toBeUndefined()
    expect(boundedCursor(1, 8)).toBeUndefined()
  })

  it("returns a resumable checkpoint, metrics, and dry-run context", async () => {
    const seen: Array<{ key: string; dryRun: boolean }> = []
    const result = await runAdminJob({
      cursor: "before",
      limit: 3,
      dryRun: true,
      list: async (cursor, limit) => {
        expect(cursor).toBe("before")
        expect(limit).toBe(3)
        return {
          items: [{ id: "a" }, { id: "a" }, { id: "b" }],
          nextCursor: "after",
          done: false,
        }
      },
      key: (item) => item.id,
      process: async (item, context) => {
        seen.push({ key: context.key, dryRun: context.dryRun })
        return { metrics: { changed: 1 } }
      },
    })
    expect(seen).toEqual([{ key: "a", dryRun: true }, { key: "b", dryRun: true }])
    expect(result.checkpoint).toEqual({ cursor: "after", done: false })
    expect(result.metrics).toMatchObject({ processed: 2, deduped: 1, changed: 2 })
  })

  it("clears the checkpoint only after a terminal page", async () => {
    const result = await runAdminJob({
      cursor: undefined,
      limit: 1,
      dryRun: false,
      list: async () => ({ items: [{ id: "a" }], nextCursor: "ignored", done: true }),
      key: (item) => item.id,
      process: async () => ({}),
    })
    expect(result.checkpoint).toEqual({ cursor: null, done: true })
  })

  it("rejects unbounded or empty work pages", async () => {
    await expect(runAdminJob({
      cursor: undefined,
      limit: 0,
      dryRun: false,
      list: async () => ({ items: [], nextCursor: null, done: true }),
      key: () => "a",
      process: async () => ({}),
    })).rejects.toThrow("limit must be positive")
  })
})
