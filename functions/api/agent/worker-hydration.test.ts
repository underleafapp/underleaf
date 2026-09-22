// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"
import { computeAgentDocumentDigest } from "./document"

const mocks = vi.hoisted(() => ({
  loadStagedSnapshot: vi.fn(),
  loadProviderContext: vi.fn(),
}))

vi.mock("./artifact-store", () => ({
  loadStagedSnapshot: mocks.loadStagedSnapshot,
  loadProviderContext: mocks.loadProviderContext,
}))

import { hydrateResumedExecution } from "./worker-hydration"

const snapshot = () => {
  const state = {
    content: [{ id: "n-1", type: "p" as const, children: [{ text: "Hello" }] }],
    title: "Document",
    publishing: {},
    variables: [],
  }
  return {
    ...state,
    cloudVersion: 1,
    digest: computeAgentDocumentDigest(state),
    initialContent: state.content,
    initialTitle: state.title,
    initialPublishing: state.publishing,
    initialVariables: state.variables,
    initialDigest: computeAgentDocumentDigest(state),
  }
}

const input = { type: "answer" as const, resumeToken: "token-1", questionId: "q-1", answer: "APA" }

beforeEach(() => {
  vi.clearAllMocks()
  mocks.loadStagedSnapshot.mockResolvedValue(snapshot())
  mocks.loadProviderContext.mockResolvedValue([])
})

describe("hydrateResumedExecution", () => {
  it("returns a typed invalid-context result when no matching paused tool call exists", async () => {
    const result = await hydrateResumedExecution({
      env: { DATA_BUCKET: {} as R2Bucket } as never,
      userId: "user-1",
      sessionId: "session-1",
      turnId: "turn-1",
      resumeInput: input,
    })

    expect(result).toEqual({
      ok: false,
      code: "PROVIDER_CONTEXT_INVALID",
      message: "Recovered provider context has no matching tool call for this resume request.",
    })
  })

  it("rejects a checkpoint whose digest no longer matches its document", async () => {
    mocks.loadStagedSnapshot.mockResolvedValue({ ...snapshot(), digest: "deadbeef" })
    const result = await hydrateResumedExecution({
      env: { DATA_BUCKET: {} as R2Bucket } as never,
      userId: "user-1",
      sessionId: "session-1",
      turnId: "turn-1",
      resumeInput: { type: "continue", resumeToken: "token-1" },
    })

    expect(result).toMatchObject({ ok: false, code: "INVALID_DOCUMENT_STATE" })
  })

  it("does not expose validator details in the resume failure message", async () => {
    mocks.loadStagedSnapshot.mockResolvedValue({
      ...snapshot(),
      content: [{ id: "n-1", type: "p", children: [{ text: 3 }] }],
    })

    const result = await hydrateResumedExecution({
      env: { DATA_BUCKET: {} as R2Bucket } as never,
      userId: "user-1",
      sessionId: "session-1",
      turnId: "turn-1",
      resumeInput: { type: "continue", resumeToken: "token-1" },
    })

    expect(result).toMatchObject({
      ok: false,
      code: "INVALID_DOCUMENT_STATE",
      message: "Recovered staged document state is invalid.",
    })
    expect(result).toHaveProperty("diagnostic")
  })
})
