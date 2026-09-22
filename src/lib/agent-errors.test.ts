import { describe, expect, it } from "vitest"
import { friendlyAgentError, friendlyUploadError } from "./agent-errors"

describe("agent error messages", () => {
  it("never renders provider or server supplied details", () => {
    expect(friendlyAgentError("BUDGET_EXHAUSTED", "SQL constraint failed at provider.example")).toBe("Your AI usage limit has been reached. Please try again later.")
    expect(friendlyAgentError("UNKNOWN", "stack trace: provider key=secret")).toBe("The agent request failed. Your message is preserved; retry when ready.")
  })

  it("maps transport statuses to recovery guidance", () => {
    expect(friendlyAgentError(undefined, undefined, 401)).toBe("Sign in to use the AI agent.")
    expect(friendlyAgentError(undefined, undefined, 503)).toContain("temporarily")
  })

  it("keeps upload exception details out of the composer", () => {
    expect(friendlyUploadError(new Error("S3 bucket secret"))).toBe("upload failed. select it again to retry.")
  })
})
