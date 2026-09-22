// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  getSessionTurn: vi.fn(),
  resolveAgentModel: vi.fn(),
  reserveTurnBudget: vi.fn(),
  resumeDurableTurn: vi.fn(),
  releaseTurnBudget: vi.fn(),
  insertChatMessageV3: vi.fn(),
  loadProviderContextForLaunch: vi.fn(),
  launchAgentTurn: vi.fn(),
  finishAgentTurn: vi.fn(),
}))

vi.mock("./turns", () => ({
  getSessionTurn: mocks.getSessionTurn,
  resumeAgentTurn: mocks.resumeDurableTurn,
  finishAgentTurn: mocks.finishAgentTurn,
}))
vi.mock("./model", () => ({ resolveAgentModel: mocks.resolveAgentModel }))
vi.mock("./request-support", () => ({
  reserveTurnBudget: mocks.reserveTurnBudget,
  releaseTurnBudget: mocks.releaseTurnBudget,
  loadProviderContextForLaunch: mocks.loadProviderContextForLaunch,
}))
vi.mock("./messages", () => ({ insertChatMessageV3: mocks.insertChatMessageV3 }))
vi.mock("./turn-launch", () => ({ launchAgentTurn: mocks.launchAgentTurn }))

import { resumeAgentTurn } from "./resume-agent-turn"

const context = () => ({
  env: { DB: {} as D1Database },
  userId: "user-1",
  userPlan: "free",
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  corsHeaders: {},
  waitUntil: vi.fn(),
})

const waitingTurn = {
  userId: "user-1",
  sessionId: "session-1",
  turnId: "turn-1",
  draftId: "draft-1",
  status: "waiting_user" as const,
  inputHash: "hash",
  baseDraftVersion: 1,
  baseDraftDigest: "1234abcd",
  resumeToken: "token-1",
  resumeKind: "answer" as const,
  resumePayload: { questionId: "question-1" },
  lastEventId: 2,
  cancelRequested: false,
  createdAt: 1,
  updatedAt: 1,
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.getSessionTurn.mockResolvedValue(waitingTurn)
  mocks.resolveAgentModel.mockReturnValue({ ok: true, provider: "openai", modelName: "gpt-5.4-mini", apiKeys: ["key"] })
  mocks.reserveTurnBudget.mockResolvedValue({ reservation: { totalReserved: true, userReserved: true } })
  mocks.resumeDurableTurn.mockResolvedValue({ ok: true, turn: { ...waitingTurn, status: "queued" } })
  mocks.loadProviderContextForLaunch.mockResolvedValue("provider-ref")
  mocks.launchAgentTurn.mockReturnValue(new Response(null, { status: 200 }))
})

describe("resumeAgentTurn request binding", () => {
  it("rejects an answer for a different question before consuming the resume token or budget", async () => {
    const response = await resumeAgentTurn(context(), {
      protocolVersion: 3,
      type: "answer",
      sessionId: "session-1",
      turnId: "turn-1",
      draftId: "draft-1",
      resumeToken: "token-1",
      questionId: "stale-question",
      answer: "Use APA",
    })

    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ code: "RESUME_QUESTION_MISMATCH" })
    expect(mocks.reserveTurnBudget).not.toHaveBeenCalled()
    expect(mocks.resumeDurableTurn).not.toHaveBeenCalled()
  })
})
