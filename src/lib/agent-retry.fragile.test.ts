import { afterEach, describe, expect, it, vi } from "vitest"
import { capRetryDelay, parseRetryAfter } from "./agent-retry"

describe("parseRetryAfter fragile inputs", () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it("accepts zero and non-negative integer delta-seconds", () => {
    expect(parseRetryAfter(new Headers({ "Retry-After": "0" }))).toBe(0)
    expect(parseRetryAfter(new Headers({ "Retry-After": "0015" }))).toBe(15)
  })

  it("rejects partial numbers instead of parseInt-prefixing them", () => {
    for (const raw of ["15junk", "1.5", "+3", "3 seconds", "0x10"]) {
      expect(parseRetryAfter(new Headers({ "Retry-After": raw }))).toBeNull()
    }
  })

  it("rejects negative delta-seconds", () => {
    expect(parseRetryAfter(new Headers({ "Retry-After": "-1" }))).toBeNull()
  })

  it("trims surrounding whitespace in a valid delta-seconds value", () => {
    expect(parseRetryAfter(new Headers({ "Retry-After": "  12  " }))).toBe(12)
  })

  it("clamps past HTTP dates to one second", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-08-20T12:00:00Z"))
    const headers = new Headers({ "Retry-After": "Wed, 19 Aug 2026 12:00:00 GMT" })
    expect(parseRetryAfter(headers)).toBe(1)
  })

  it("rounds future HTTP dates up to avoid retrying early", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-08-20T12:00:00.250Z"))
    const headers = new Headers({ "Retry-After": "Thu, 20 Aug 2026 12:00:02 GMT" })
    expect(parseRetryAfter(headers)).toBe(2)
  })
})

describe("capRetryDelay non-finite inputs", () => {
  it("maps NaN and infinities to safe finite bounds", () => {
    expect(capRetryDelay(Number.NaN)).toBe(1)
    expect(capRetryDelay(Number.NEGATIVE_INFINITY)).toBe(1)
    expect(capRetryDelay(Number.POSITIVE_INFINITY)).toBe(15)
  })
})
