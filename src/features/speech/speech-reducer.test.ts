import { describe, expect, it } from "vitest"
import { createSpeechState, speechReducer } from "./speech-reducer"

describe("speech lifecycle reducer", () => {
  it("accumulates final text while keeping interim text transient", () => {
    let state = createSpeechState()
    state = speechReducer(state, { type: "started" })
    state = speechReducer(state, { type: "result", result: { finalTranscript: "hello", interimTranscript: "world" } })
    expect(state).toMatchObject({ status: "recording", transcript: "hello", interimTranscript: "world" })
    state = speechReducer(state, { type: "result", result: { finalTranscript: "again", interimTranscript: "" } })
    expect(state).toMatchObject({ transcript: "hello again", interimTranscript: "" })
  })

  it("models errors and reset without browser globals", () => {
    let state = speechReducer(createSpeechState(), { type: "error", error: "not-allowed" })
    expect(state).toMatchObject({ status: "error", error: "not-allowed" })
    state = speechReducer(state, { type: "reset" })
    expect(state).toEqual(createSpeechState())
  })
})
