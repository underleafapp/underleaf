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
    expect(result.messages.at(-1)?.text).toBe("Usage exhausted")
    expect(result.lastEventId).toBe(4)
  })
  it("renders persisted questions as text instead of JSON", () => {
    const result = agentReducer(waiting, { type: "APPLY_RECOVERY", payload: { ...recovery("waiting_user"), messages: [{ id: "q", role: "assistant", displayKind: "question", content: { question: "Which font?" } }] } })
    expect(result.messages[0].text).toBe("Which font?")
  })
})
