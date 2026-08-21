// @vitest-environment node
import { describe, expect, it, vi } from "vitest"
import { createSession } from "./auth"

type PreparedCall = {
  sql: string
  bindings: unknown[]
}

function recordingDb(activeCount = 21) {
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
            first: vi.fn().mockResolvedValue(
              /SELECT\s+COUNT\(\*\)/i.test(sql) ? { count: activeCount } : null,
            ),
          }
        },
      }
    },
  } as unknown as D1Database

  return { db, calls }
}

describe("createSession fragile invariants", () => {
  it("uses the count only as a gate and computes overflow from current rows", async () => {
    vi.spyOn(crypto, "randomUUID").mockReturnValue("00000000-0000-4000-8000-000000000001")
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-08-21T00:00:00Z"))

    try {
      const { db, calls } = recordingDb(25)
      await createSession(db, "user-1")

      expect(calls.some(({ sql }) => /SELECT\s+COUNT\(\*\)/i.test(sql))).toBe(true)

      const prune = calls.find(({ sql }) => /OFFSET\s+\?/i.test(sql))
      expect(prune).toBeDefined()
      expect(prune!.sql).toMatch(/ORDER BY\s+expires_at\s+DESC,\s*created_at\s+DESC,\s*id\s+DESC/i)
      expect(prune!.bindings.at(-1)).toBe(20)
      expect(prune!.bindings).not.toContain(5)
    } finally {
      vi.useRealTimers()
      vi.restoreAllMocks()
    }
  })

  it("does not issue the prune statement when the active set is already within the cap", async () => {
    const { db, calls } = recordingDb(20)
    await createSession(db, "user-1")
    expect(calls.some(({ sql }) => /OFFSET\s+\?/i.test(sql))).toBe(false)
  })
})
