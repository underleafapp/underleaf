import { describe, it, expect } from "vitest"
import {
  AGENT_MAX_RETRIES,
  MAX_RETRY_DELAY_S,
  isTransientSseError,
  parseRetryAfter,
  capRetryDelay,
} from "./agent-retry"

describe("isTransientSseError", () => {
  it("returns true for MODEL_UNAVAILABLE and MODEL_TIMEOUT", () => {
    expect(isTransientSseError("MODEL_UNAVAILABLE")).toBe(true)
    expect(isTransientSseError("MODEL_TIMEOUT")).toBe(true)
  })

  it("returns false for rate limits and anything else", () => {
    expect(isTransientSseError("MODEL_RATE_LIMITED")).toBe(false)
    expect(isTransientSseError("BOTH_MODELS_RATE_LIMITED")).toBe(false)
    expect(isTransientSseError("RATE_LIMIT_EXCEEDED")).toBe(false)
    expect(isTransientSseError("something else")).toBe(false)
    expect(isTransientSseError("")).toBe(false)
  })
})

describe("parseRetryAfter", () => {
  it("parses integer seconds", () => {
    const headers = new Headers({ "Retry-After": "15" })
    expect(parseRetryAfter(headers)).toBe(15)
  })

  it("parses HTTP-date format", () => {
    const future = new Date(Date.now() + 30_000)
    const headers = new Headers({ "Retry-After": future.toUTCString() })
    const result = parseRetryAfter(headers)
    expect(result).not.toBeNull()
    expect(result!).toBeGreaterThanOrEqual(29)
    expect(result!).toBeLessThanOrEqual(30)
  })

  it("returns null when the header is absent or unparseable", () => {
    expect(parseRetryAfter(undefined)).toBeNull()
    expect(parseRetryAfter(new Headers())).toBeNull()
    expect(parseRetryAfter(new Headers({ "Retry-After": "not-a-date" }))).toBeNull()
  })
})

describe("capRetryDelay", () => {
  it("floors at 1 second", () => {
    expect(capRetryDelay(0)).toBe(1)
    expect(capRetryDelay(-5)).toBe(1)
  })

  it("caps at MAX_RETRY_DELAY_S", () => {
    expect(capRetryDelay(MAX_RETRY_DELAY_S + 100)).toBe(MAX_RETRY_DELAY_S)
  })

  it("rounds to whole seconds", () => {
    expect(capRetryDelay(4.6)).toBe(5)
    expect(capRetryDelay(2.4)).toBe(2)
  })

  it("keeps values within the bounds unchanged", () => {
    expect(capRetryDelay(3)).toBe(3)
  })
})

describe("constants", () => {
  it("allows up to 2 retries", () => {
    expect(AGENT_MAX_RETRIES).toBe(2)
  })
})
