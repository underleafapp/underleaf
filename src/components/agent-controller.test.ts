import { describe, expect, it } from "vitest"
import { agentReducer, initialAgentState, type AgentControllerState } from "./agent-controller"

const waiting: AgentControllerState = {
  ...initialAgentState, phase: "waiting_compile", activeTurnId: "turn", lastEventId: 4,
  activeCompileRequest: { resumeToken: "used", attempt: 1 },
  terminalDocument: { title: "Old", content: [], publishing: {}, variables: [] },
}
const recovery = (status: string, lastEventId = 4): any => ({ turnId: "turn", status, lastEventId, messages: [] })

describe("agent recovery transitions", () => {
  it("clears consumed compile tokens on authoritative recovery", () => {
    const result = agentReducer(waiting, { type: "APPLY_RECOVERY", payload: recovery("completed") })
    expect(result.activeCompileRequest).toBeNull()
    expect(result.phase).toBe("completed")
  })
  it("ignores a recovery response older than streamed events", () => {
    expect(agentReducer(waiting, { type: "APPLY_RECOVERY", payload: recovery("running", 1) })).toBe(waiting)
  })
  it("ignores recovery from another turn", () => {
    expect(agentReducer(waiting, { type: "APPLY_RECOVERY", payload: { ...recovery("completed"), turnId: "old" } })).toBe(waiting)
  })
  it("never carries a previous terminal document into a new turn", () => {
    const result = agentReducer(waiting, { type: "START_TURN", turnId: "next" })
    expect(result.terminalDocument).toBeNull()
    expect(result.terminalSnapshotMetadata).toBeNull()
  })
  it("surfaces HTTP resume errors despite a nonzero SSE cursor", () => {
    const result = agentReducer(waiting, { type: "REQUEST_FAILED", code: "BUDGET_EXHAUSTED", message: "Usage exhausted" })
    expect(result.phase).toBe("failed")
    expect(result.messages.at(-1)?.text).toBe("Your AI usage limit has been reached. Please try again later.")
    expect(result.lastEventId).toBe(4)
  })
  it("renders persisted V3 questions as text", () => {
    const result = agentReducer(waiting, { type: "APPLY_RECOVERY", payload: { ...recovery("waiting_user"), messages: [{ id: "q", role: "assistant", displayKind: "question", content: "Which font?" }] } })
    expect(result.messages[0].text).toBe("Which font?")
  })

  it("holds completion text until the document commit settles", () => {
    const finished = agentReducer(
      { ...initialAgentState, phase: "running", activeTurnId: "turn", lastEventId: 1 },
      {
        type: "APPLY_SSE_EVENT",
        event: {
          protocolVersion: 3,
          sessionId: "session",
          turnId: "turn",
          eventId: 2,
          type: "turn_finished",
          outcome: "completed",
          message: "Added the code",
        },
      },
    )
    expect(finished.messages).toHaveLength(0)
    expect(finished.pendingCompletionMessage?.text).toBe("Added the code")

    const committing = agentReducer(finished, { type: "BEGIN_COMMIT" })
    expect(committing.phase).toBe("committing")
    expect(committing.currentActivity?.message).toMatch(/Applying and saving/)

    const settled = agentReducer(committing, { type: "SETTLE_TURN" })
    expect(settled.phase).toBe("idle")
    expect(settled.messages.at(-1)?.text).toBe("Added the code")
    expect(settled.pendingCompletionMessage).toBeNull()
  })

  it("appends activity markers instead of replacing the previous tool step", () => {
    const running: AgentControllerState = {
      ...initialAgentState,
      phase: "running",
      activeTurnId: "turn",
      lastEventId: 1,
    }
    const first = agentReducer(running, {
      type: "APPLY_SSE_EVENT",
      event: {
        protocolVersion: 3,
        sessionId: "session",
        turnId: "turn",
        eventId: 2,
        type: "activity",
        kind: "edit",
        message: "Prepared insertNodes in the staged document",
      },
    })
    const second = agentReducer(first, {
      type: "APPLY_SSE_EVENT",
      event: {
        protocolVersion: 3,
        sessionId: "session",
        turnId: "turn",
        eventId: 3,
        type: "activity",
        kind: "edit",
        message: "Updating the document title",
      },
    })

    expect(second.messages.map((message) => message.text)).toEqual([
      "Adding content to the document",
      "Updating the document title",
    ])
    expect(second.messages.every((message) => message.kind === "activity")).toBe(true)
  })
})
