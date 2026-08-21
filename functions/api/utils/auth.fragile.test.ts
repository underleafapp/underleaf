// @vitest-environment node
import { describe, expect, it, vi } from "vitest"
import { createSession } from "./auth"

type PreparedCall = {
  sql: string
  bindings: unknown[]
}

function recordingDb() {
  const calls: PreparedCall[] = []
  const db = {
    prepare(sql: string) {
      const call: PreparedCall = { sql, bindings: [] }
      calls.push(call)
      return {
        bind(...bindings: unknown[]) {
          call.bindings = bindings
          return {
            run: vi.fn().mockResolvedValue({ meta: { changes: 0 } }),
            first: vi.fn().mockResolvedValue(null),
          }
        },
      }
    },
  } as unknown as D1Database

  return { db, calls }
}

describe("createSession fragile invariants", () => {
  it("prunes overflow with one set-based statement instead of a stale count", async () => {
    vi.spyOn(crypto, "randomUUID").mockReturnValue("00000000-0000-4000-8000-000000000001")
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-08-21T00:00:00Z"))

    try {
      const { db, calls } = recordingDb()
      await createSession(db, "user-1")

      expect(calls.some(({ sql }) => /SELECT\s+COUNT\(\*\)/i.test(sql))).toBe(false)

      const prune = calls.find(({ sql }) => /OFFSET\s+\?/i.test(sql))
      expect(prune).toBeDefined()
      expect(prune!.sql).toMatch(/ORDER BY\s+expires_at\s+DESC,\s*created_at\s+DESC,\s*id\s+DESC/i)
      expect(prune!.bindings.at(-1)).toBe(20)
    } finally {
      vi.useRealTimers()
      vi.restoreAllMocks()
    }
  })
})
