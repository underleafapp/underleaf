import { describe, expect, it } from "vitest"
import { createProviderStream, createTestEnv, createTestUser } from "./testing"

describe("typed API test builders", () => {
  it("creates a complete user row while allowing explicit overrides", () => {
    const user = createTestUser({ id: "u-1", plan: "pro" })

    expect(user).toMatchObject({ id: "u-1", plan: "pro", email: "user@example.test" })
    expect(user.dodo_customer_id).toBeNull()
  })

  it("creates an environment with isolated default bindings", async () => {
    const env = createTestEnv({ APP_ENV: "staging-test" })

    expect(env.APP_ENV).toBe("staging-test")
    expect(env.DB).toBeDefined()
    expect(env.AGENT_SESSIONS).toBeDefined()
  })

  it("preserves provider chunk order in an async iterable", async () => {
    const chunks = [{ type: "text" as const, content: "one" }, { type: "finish" as const }]
    const received: typeof chunks = []

    for await (const chunk of createProviderStream(chunks)) received.push(chunk)

    expect(received).toEqual(chunks)
  })
})
