import { act, fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { useAuthStore, type User } from "@/lib/auth-store"
import { AgentConnectionsSection } from "./agent-connections-section"
import { agentAccessClient } from "@/features/agent-access/client"

vi.mock("@/features/agent-access/client", () => ({ agentAccessClient: { grants: vi.fn(), revoke: vi.fn() } }))
const account = (id: string): User => ({ id, email: `${id}@example.test`, name: id, avatar_url: null, plan: "free" })
const grants = (id: string) => ({ grants: [{ id, name: `${id} client`, scopes: ["documents:read" as const], createdAt: Date.now(), lastUsedAt: null, revokedAt: null }] })

describe("agent connections", () => {
  beforeEach(() => { vi.resetAllMocks(); useAuthStore.setState({ user: account("first"), loading: false }) })
  it("revokes a connection and removes it after the server confirms", async () => {
    vi.mocked(agentAccessClient.grants).mockResolvedValue(grants("first"))
    vi.mocked(agentAccessClient.revoke).mockResolvedValue({ revoked: true })
    render(<AgentConnectionsSection />)
    await screen.findByText("first client")
    fireEvent.click(screen.getByRole("button", { name: "Revoke" }))
    await screen.findByText("No connected agents.")
    expect(agentAccessClient.revoke).toHaveBeenCalledWith("first", expect.any(AbortSignal))
  })
  it("keeps a failed revoke visible and reports its error", async () => {
    vi.mocked(agentAccessClient.grants).mockResolvedValue(grants("first"))
    vi.mocked(agentAccessClient.revoke).mockRejectedValue(new Error("Connection unavailable"))
    render(<AgentConnectionsSection />)
    fireEvent.click(await screen.findByRole("button", { name: "Revoke" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("Connection unavailable")
    expect(screen.getByText("first client")).toBeVisible()
  })
  it("clears old grants immediately during an account switch", async () => {
    vi.mocked(agentAccessClient.grants).mockResolvedValueOnce(grants("first")).mockImplementationOnce(() => new Promise(() => undefined))
    render(<AgentConnectionsSection />)
    await screen.findByText("first client")
    act(() => { useAuthStore.setState({ user: account("second") }) })
    expect(screen.queryByText("first client")).not.toBeInTheDocument()
    expect(screen.getByRole("status")).toHaveTextContent("Loading connections")
    expect(vi.mocked(agentAccessClient.grants).mock.calls[0][0]?.aborted).toBe(true)
  })
})
