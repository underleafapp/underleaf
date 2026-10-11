import { beforeEach, describe, expect, it, vi } from "vitest"
import { computeAgentDocumentDigest } from "./document"
import type { StagedSnapshotPayload } from "./artifact-store"
import { executeAgentToolBatch } from "./worker-tool-batch"

const mocks = vi.hoisted(() => ({ saveStagedSnapshot: vi.fn(async () => "checkpoint") }))
vi.mock("./artifact-store", async (importOriginal) => ({
  ...await importOriginal<typeof import("./artifact-store")>(),
  saveStagedSnapshot: mocks.saveStagedSnapshot,
}))

const node = (id: string, text: string) => ({ id, type: "p" as const, children: [{ text }] })

function snapshot(): StagedSnapshotPayload {
  const state = { content: [node("n-1", "Hello")], title: "Document", publishing: {}, variables: [] }
  const digest = computeAgentDocumentDigest(state)
  return {
    ...state,
    cloudVersion: 1,
    digest,
    initialDigest: digest,
    initialContent: state.content,
    initialTitle: state.title,
    initialPublishing: state.publishing,
    initialVariables: state.variables,
  }
}

const base = () => ({
  snapshot: snapshot(),
  baseDraftVersion: 1,
  baseDraftDigest: snapshot().digest,
  userRequest: "Add a paragraph",
  bucket: undefined,
  userId: "user-1",
  sessionId: "session-1",
  turnId: "turn-1",
  emitActivity: vi.fn(async (_kind: string, _message: string) => undefined),
})

beforeEach(() => vi.clearAllMocks())

describe("agent worker tool batches", () => {
  it("applies successful edits in order and persists one validated snapshot", async () => {
    const result = await executeAgentToolBatch({
      ...base(),
      calls: [
        { toolCallId: "insert", name: "insertNodes", args: { nodes: [node("n-2", "World")] } },
        { toolCallId: "title", name: "setTitle", args: { title: "Updated" } },
      ],
    })
    expect(result.snapshot.content.map((item) => item.id)).toEqual(["n-1", "n-2"])
    expect(result.snapshot.title).toBe("Updated")
    expect(result.toolResults).toHaveLength(2)
    expect(mocks.saveStagedSnapshot).toHaveBeenCalledOnce()
  })

  it("requires compilation before accepting completion of an edited snapshot", async () => {
    const result = await executeAgentToolBatch({
      ...base(),
      calls: [
        { toolCallId: "insert", name: "insertNodes", args: { nodes: [node("n-2", "World")] } },
        { toolCallId: "complete", name: "complete", args: { changesMade: ["Added"], validation: "valid", message: "Done" } },
      ],
    })
    expect(result.snapshot.content).toHaveLength(2)
    expect(result.controlCall).toBeNull()
    expect(JSON.stringify(result.toolResults)).toContain("Compile the edited document")
  })

  it("rejects false change claims on an unchanged snapshot", async () => {
    const result = await executeAgentToolBatch({
      ...base(),
      calls: [{
        toolCallId: "complete",
        name: "complete",
        args: { changesMade: ["Added"], validation: "valid", message: "Done" },
      }],
    })
    expect(result.controlCall).toBeNull()
    expect(JSON.stringify(result.toolResults)).toContain("digest is unchanged")
  })

  it("allows an explicitly explained no-op completion", async () => {
    const result = await executeAgentToolBatch({
      ...base(),
      calls: [{
        toolCallId: "complete",
        name: "complete",
        args: { changesMade: [], validation: "No changes needed", message: "Already correct" },
      }],
    })
    expect(result.controlCall).toMatchObject({ type: "complete" })
    expect(result.toolResults[0]).toMatchObject({ output: { value: { ok: true } } })
  })

  it("prevents later operations after the first batch failure", async () => {
    const result = await executeAgentToolBatch({
      ...base(),
      calls: [
        { toolCallId: "bad", name: "insertNodes", args: { nodes: [node("n-1", "duplicate")] } },
        { toolCallId: "title", name: "setTitle", args: { title: "Must not apply" } },
      ],
    })
    expect(result.snapshot.title).toBe("Document")
    expect(JSON.stringify(result.toolResults)).toContain("earlier operation")
  })

  it("returns bounded skill data to the model without marking discovery as a document edit", async () => {
    const input = base()
    const result = await executeAgentToolBatch({
      ...input,
      calls: [
        { toolCallId: "catalog", name: "listSkills", args: {} },
        { toolCallId: "layout", name: "readSkill", args: { skillId: "check-pdf-layout" } },
      ],
    })

    expect(result.toolResults).toHaveLength(2)
    expect(result.toolResults[0]).toMatchObject({
      type: "tool-result",
      toolName: "listSkills",
      output: { value: { ok: true, operation: { type: "listSkills", skills: expect.any(Array) } } },
    })
    expect(result.toolResults[1]).toMatchObject({
      type: "tool-result",
      toolName: "readSkill",
      output: { value: { ok: true, operation: { skillId: "check-pdf-layout", instructions: expect.stringContaining("does not show rendered pages") } } },
    })
    expect(input.emitActivity.mock.calls.map(([kind]) => kind)).toEqual(["skill", "skill"])
    expect(input.emitActivity.mock.calls.map(([, message]) => message)).toEqual([
      "Checking built-in document skills",
      "Loading built-in skill instructions",
    ])
    expect(result.snapshot.content).toEqual(snapshot().content)
  })
})
