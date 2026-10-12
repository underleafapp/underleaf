// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"
import { onRequestDelete, onRequestGet, onRequestPost } from "./index"

const authMocks = vi.hoisted(() => ({ getSessionUser: vi.fn() }))
vi.mock("../../../utils/auth", () => ({
  getSessionUser: authMocks.getSessionUser,
  getContextSessionUser: authMocks.getSessionUser,
}))
vi.mock("../../../utils/rate-limit", () => ({ isRateLimited: vi.fn() }))

import { getSessionUser } from "../../../utils/auth"
import { isRateLimited } from "../../../utils/rate-limit"

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getSessionUser).mockResolvedValue({ user: { id: "user-1" } } as any)
  vi.mocked(isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
})

describe("V2 snapshot endpoint", () => {
  it("rejects unbounded snapshot metadata rather than storing arbitrary request-sized strings", async () => {
    const db = {
      prepare: vi.fn(() => ({
        bind: vi.fn(() => ({ first: vi.fn().mockResolvedValue({ document_version: 2 }), run: vi.fn() })),
      })),
    } as unknown as D1Database
    const response = await onRequestPost({
      request: new Request("https://example.test/api/drafts/draft-1/snapshots", {
        method: "POST",
        body: JSON.stringify({
          id: "snapshot-1",
          label: "x".repeat(501),
          data: { title: "Snapshot", content: [], publishing: {}, variables: [] },
        }),
      }),
      env: { DB: db }, params: { id: "draft-1" }, data: { logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } },
    } as any)

    expect(response.status).toBe(400)
    expect((await response.json()).code).toBe("SNAPSHOT_VALIDATION_FAILED")
  })

  it("uses validated snapshot data as the source of title and node count", async () => {
    const statements: string[] = []
    const bindings: unknown[][] = []
    const batch = vi.fn(async (prepared: Array<{ sql?: string }>) => prepared.map((statement, index) => ({
      results: [],
      meta: { changes: index === 0 ? 1 : 0 },
      ...(statement.sql ? { query: statement.sql } : {}),
    })))
    const db = {
      prepare: vi.fn((sql: string) => {
        statements.push(sql)
        return {
          bind: (...values: unknown[]) => {
            bindings.push(values)
            return {
              first: vi.fn().mockResolvedValue({ document_version: 2 }),
              run: vi.fn().mockResolvedValue({}),
            }
          },
        }
      }),
      batch,
    } as unknown as D1Database
    const request = new Request("https://example.test/api/drafts/draft-1/snapshots", {
      method: "POST",
      body: JSON.stringify({
        id: "snapshot-1",
        // These duplicate presentation fields must not override snapshot data.
        title: "untrusted title",
        nodeCount: 999,
        type: "manual_save",
        data: {
          title: "Canonical snapshot title",
          content: [
            { id: "one", type: "p", children: [{ text: "one" }] },
            { id: "two", type: "p", children: [{ text: "two" }] },
          ],
          publishing: {},
          variables: [],
        },
      }),
    })
    const response = await onRequestPost({
      request,
      env: { DB: db },
      params: { id: "draft-1" },
      data: { logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } },
    } as any)

    expect(response.status).toBe(200)
    expect(statements.join("\n")).toContain("node_count")
    const insertBindings = bindings.find((values) => values.includes("snapshot-1"))
    expect(insertBindings).toContain("Canonical snapshot title")
    expect(insertBindings).toContain(2)
    expect(insertBindings).not.toContain("untrusted title")
    expect(insertBindings).not.toContain(999)
    expect(batch).toHaveBeenCalledOnce()
    expect(batch.mock.calls[0][0]).toHaveLength(3)
  })

  it("returns a client error for malformed snapshot-delete bodies before issuing D1 writes", async () => {
    const db = { prepare: vi.fn() } as unknown as D1Database
    const response = await onRequestDelete({
      request: new Request("https://example.test/api/drafts/draft-1/snapshots", { method: "DELETE", body: JSON.stringify({ id: { bad: true } }) }),
      env: { DB: db }, params: { id: "draft-1" }, data: { logger: { error: vi.fn() } },
    } as any)
    expect(response.status).toBe(400)
    expect(db.prepare).not.toHaveBeenCalled()
  })

  it("omits null metadata fields while preserving valid fields in onRequestGet", async () => {
    const validData = JSON.stringify({
      title: "Doc Title",
      content: [{ id: "n1", type: "p", children: [{ text: "hi" }] }],
      publishing: {},
      variables: [],
    })
    const rows = [
      {
        id: "snap-nulls",
        draft_id: "draft-1",
        timestamp: 1700000000,
        title: "Doc Title",
        node_count: 1,
        type: "auto_save",
        agent_session_id: null,
        agent_turn_index: null,
        parent_snapshot_id: null,
        label: null,
        data: validData,
      },
      {
        id: "snap-agent",
        draft_id: "draft-1",
        timestamp: 1700000010,
        title: "Agent Turn",
        node_count: 1,
        type: "manual_save",
        agent_session_id: "sess-1",
        agent_turn_index: 0,
        parent_snapshot_id: "snap-nulls",
        label: "agent label",
        data: validData,
      },
    ]

    const db = {
      prepare: vi.fn(() => ({
        bind: vi.fn(() => ({
          all: vi.fn().mockResolvedValue({ results: rows }),
        })),
      })),
    } as unknown as D1Database

    const response = await onRequestGet({
      request: new Request("https://example.test/api/drafts/draft-1/snapshots"),
      env: { DB: db },
      params: { id: "draft-1" },
      data: { logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } },
    } as any)

    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.snapshots).toHaveLength(2)

    // First row had null for optional metadata: those properties must be omitted
    const first = body.snapshots[0]
    expect(first.id).toBe("snap-nulls")
    expect("agentSessionId" in first).toBe(false)
    expect("agentTurnIndex" in first).toBe(false)
    expect("parentSnapshotId" in first).toBe(false)
    expect("label" in first).toBe(false)

    // Second row had valid values (including agentTurnIndex: 0)
    const second = body.snapshots[1]
    expect(second.id).toBe("snap-agent")
    expect(second.agentSessionId).toBe("sess-1")
    expect(second.agentTurnIndex).toBe(0)
    expect(second.parentSnapshotId).toBe("snap-nulls")
    expect(second.label).toBe("agent label")
  })
})
