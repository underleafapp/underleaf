import { describe, expect, it, vi } from "vitest"
import {
  TurnArtifactError,
  loadProviderContextArtifact,
  loadProviderContextArtifactReference,
  loadStagedSnapshotArtifact,
  saveProviderContextArtifact,
  saveStagedSnapshotArtifact,
  turnArtifactKey,
  validateProviderContextReference,
  validateTurnArtifactKey,
  type StagedSnapshotArtifact,
} from "./turn-artifacts"

const identity = { userId: "user-1", sessionId: "session-1", turnId: "turn-1" }
const snapshot: StagedSnapshotArtifact = {
  title: "Document",
  content: [{ id: "node-1", type: "p", children: [{ text: "Hello" }] }],
  publishing: {},
  variables: [],
  cloudVersion: 4,
  digest: "deadbeef",
  initialDigest: "deadbeef",
  userRequest: "Edit the document",
}

function bucketWith(objects = new Map<string, string>()) {
  return {
    put: vi.fn(async (key: string, value: string) => { objects.set(key, value) }),
    get: vi.fn(async (key: string) => {
      const value = objects.get(key)
      return value === undefined ? null : { text: async () => value }
    }),
    objects,
  } as unknown as R2Bucket & { objects: Map<string, string> }
}

describe("turn artifact repository", () => {
  it("constructs stable, traversal-safe keys", () => {
    expect(turnArtifactKey(identity, "staged-snapshot")).toBe("agent-checkpoints/user-1/session-1/turn-1/staged.json")
    expect(turnArtifactKey(identity, "provider-context")).toContain("provider-context.json")
    expect(() => turnArtifactKey({ ...identity, sessionId: "../other" }, "staged-snapshot")).toThrow(TurnArtifactError)
    expect(() => turnArtifactKey({ ...identity, turnId: " turn-1" }, "staged-snapshot")).toThrow(TurnArtifactError)
    expect(() => validateTurnArtifactKey("agent-checkpoints/user/session/../../staged.json", "staged-snapshot")).toThrow(TurnArtifactError)
  })

  it("writes and reads a versioned validated staged snapshot envelope", async () => {
    const bucket = bucketWith()
    const key = await saveStagedSnapshotArtifact(bucket, identity, snapshot)
    expect(key).toBe(turnArtifactKey(identity, "staged-snapshot"))
    const stored = JSON.parse(bucket.objects.get(key) ?? "{}") as Record<string, unknown>
    expect(stored).toMatchObject({ version: 1, kind: "staged-snapshot" })
    await expect(loadStagedSnapshotArtifact(bucket, identity)).resolves.toEqual(snapshot)
  })

  it("rejects malformed or unvalidated artifacts before a worker can consume them", async () => {
    const bucket = bucketWith()
    const key = turnArtifactKey(identity, "staged-snapshot")
    bucket.objects.set(key, JSON.stringify({ version: 1, kind: "staged-snapshot", payload: { title: "missing content" } }))
    await expect(loadStagedSnapshotArtifact(bucket, identity)).rejects.toMatchObject({ code: "INVALID_PAYLOAD" })
    await expect(saveStagedSnapshotArtifact(undefined, identity, snapshot)).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" })
  })

  it("validates provider context envelopes and reports missing objects as null", async () => {
    const bucket = bucketWith()
    const context = [{ role: "user", content: "Hello" }, { role: "assistant", content: [] }]
    const key = await saveProviderContextArtifact(bucket, identity, context)
    expect(await loadProviderContextArtifact(bucket, key, identity)).toEqual(context)
    expect(await loadProviderContextArtifact(bucket, { ...identity, turnId: "missing" })).toBeNull()
    expect(() => validateProviderContextReference(key, { ...identity, userId: "other-user" })).toThrow(TurnArtifactError)
    await expect(loadProviderContextArtifact(bucket, key, { ...identity, sessionId: "other-session" })).rejects.toMatchObject({ code: "INVALID_KEY" })
  })

  it("loads a promoted context by a safe previous-turn reference", async () => {
    const bucket = bucketWith()
    const previousTurn = { ...identity, turnId: "previous-turn" }
    const key = await saveProviderContextArtifact(bucket, previousTurn, [{ role: "user", content: "Earlier work" }])

    await expect(loadProviderContextArtifactReference(bucket, key)).resolves.toEqual([
      { role: "user", content: "Earlier work" },
    ])
    await expect(loadProviderContextArtifactReference(bucket, key, { userId: "other-user", sessionId: identity.sessionId }))
      .rejects.toMatchObject({ code: "INVALID_KEY" })
    await expect(loadProviderContextArtifactReference(bucket, key, { userId: identity.userId, sessionId: identity.sessionId })).resolves.toEqual([
      { role: "user", content: "Earlier work" },
    ])
    await expect(loadProviderContextArtifactReference(bucket, "uploads/user/file.json"))
      .rejects.toMatchObject({ code: "INVALID_KEY" })
  })
})
