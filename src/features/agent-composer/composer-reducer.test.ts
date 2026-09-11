import { describe, expect, it } from "vitest"
import {
  composeDictationPreview,
  composerReducer,
  createComposerState,
  createSubmissionCommand,
} from "./composer-reducer"

describe("agent composer reducer", () => {
  it("keeps dictation base and manual-pause transitions explicit", () => {
    let state = composerReducer(createComposerState("draft"), { type: "begin-dictation", base: "draft" })
    expect(composeDictationPreview(state, "hello", "world")).toBe("draft hello world")
    state = composerReducer(state, { type: "set-input", value: "draft edited" })
    state = composerReducer(state, { type: "pause-dictation" })
    expect(state).toMatchObject({ input: "draft edited", dictationActive: true, dictationPaused: true })
    expect(composerReducer(state, { type: "stop-dictation" }).dictationActive).toBe(false)
  })

  it("builds one validated command and supplies attachment-only copy", () => {
    expect(createSubmissionCommand("  ", [])).toBeNull()
    expect(createSubmissionCommand("", [{ id: "1", filename: "a.png", preview: "/a", contentType: "image/png" }])).toEqual({
      message: "Please review the attached image.",
      attachments: [{ id: "1", filename: "a.png", preview: "/a", contentType: "image/png" }],
    })
    expect(createSubmissionCommand("hello", [{ id: "", filename: "", preview: "", contentType: "" }])).toEqual({ message: "hello" })
  })
})
