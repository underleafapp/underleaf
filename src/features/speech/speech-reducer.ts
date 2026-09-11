import type { SpeechErrorCode, SpeechResult } from "./speech-recognizer"

export interface SpeechState {
  status: "idle" | "recording" | "error"
  transcript: string
  interimTranscript: string
  error: SpeechErrorCode | null
}

export type SpeechAction =
  | { type: "started" }
  | { type: "result"; result: SpeechResult }
  | { type: "error"; error: SpeechErrorCode }
  | { type: "ended" }
  | { type: "reset" }

export function createSpeechState(): SpeechState {
  return { status: "idle", transcript: "", interimTranscript: "", error: null }
}

function joinWithSpace(previous: string, next: string): string {
  if (!next) return previous
  if (!previous) return next
  return previous + (previous.endsWith(" ") ? "" : " ") + next
}

export function speechReducer(state: SpeechState, action: SpeechAction): SpeechState {
  switch (action.type) {
    case "started":
      return { ...state, status: "recording", error: null, interimTranscript: "" }
    case "result":
      return {
        ...state,
        status: "recording",
        transcript: joinWithSpace(state.transcript, action.result.finalTranscript),
        interimTranscript: action.result.interimTranscript,
      }
    case "error":
      return { ...state, status: "error", error: action.error, interimTranscript: "" }
    case "ended":
      return { ...state, status: "idle", interimTranscript: "" }
    case "reset":
      return createSpeechState()
  }
}
