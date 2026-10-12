import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { useAuthStore, type User } from "@/lib/auth-store"
import { DeviceAuthorizationPage } from "./device-authorization-page"
import { agentAccessClient } from "./client"

vi.mock("./client", () => ({ agentAccessClient: { authorization: vi.fn(), decide: vi.fn(), signInUrl: vi.fn() } }))
const account = (id: string): User => ({ id, email: `${id}@example.test`, name: id, avatar_url: null, plan: "free" })
const authorization = (userCode = "ABCD-EFGH") => ({ authorization: { clientName: "Underleaf CLI", userCode, scopes: ["documents:read" as const, "documents:write" as const], expiresAt: Date.now() + 60_000, status: "pending" as const } })

describe("device authorization", () => {
  beforeEach(() => { vi.resetAllMocks(); useAuthStore.setState({ user: account("first"), loading: false }) })
  it("shows the requested client, code and access, and requires an explicit decision", async () => {
    vi.mocked(agentAccessClient.authorization).mockResolvedValue(authorization())
    vi.mocked(agentAccessClient.decide).mockResolvedValue({ status: "approved" })
    render(<DeviceAuthorizationPage code="ABCD-EFGH" />)
    await screen.findByText("Underleaf CLI")
    expect(screen.getByText("ABCD-EFGH")).toBeVisible()
    expect(agentAccessClient.decide).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "Connect" }))
    await screen.findByText(/Connected\. Return/)
    expect(agentAccessClient.decide).toHaveBeenCalledWith("ABCD-EFGH", true, expect.any(AbortSignal))
  })
  it("does not approve when the user declines", async () => {
    vi.mocked(agentAccessClient.authorization).mockResolvedValue(authorization())
    vi.mocked(agentAccessClient.decide).mockResolvedValue({ status: "denied" })
    render(<DeviceAuthorizationPage code="ABCD-EFGH" />)
    fireEvent.click(await screen.findByRole("button", { name: "Decline" }))
    await screen.findByText(/Connection declined/)
    expect(agentAccessClient.decide).toHaveBeenCalledWith("ABCD-EFGH", false, expect.any(AbortSignal))
  })
  it("cancels old authorization reads when the code changes", async () => {
    let complete: ((result: ReturnType<typeof authorization>) => void) | undefined
    vi.mocked(agentAccessClient.authorization).mockImplementationOnce(() => new Promise(resolve => { complete = resolve })).mockResolvedValue(authorization("NEW-CODE"))
    const { rerender } = render(<DeviceAuthorizationPage code="OLD-CODE" />)
    rerender(<DeviceAuthorizationPage code="NEW-CODE" />)
    await screen.findByText("NEW-CODE")
    await act(async () => { complete?.(authorization("OLD-CODE")) })
    expect(screen.queryByText("OLD-CODE")).not.toBeInTheDocument()
    expect(vi.mocked(agentAccessClient.authorization).mock.calls[0][1]?.aborted).toBe(true)
  })
  it("keeps an old account's pending decision from appearing in the new account", async () => {
    let complete: ((result: { status: "approved" }) => void) | undefined
    vi.mocked(agentAccessClient.authorization).mockResolvedValue(authorization())
    vi.mocked(agentAccessClient.decide).mockImplementation(() => new Promise(resolve => { complete = resolve }))
    render(<DeviceAuthorizationPage code="ABCD-EFGH" />)
    fireEvent.click(await screen.findByRole("button", { name: "Connect" }))
    act(() => { useAuthStore.setState({ user: account("second") }) })
    await screen.findByText("second@example.test")
    await act(async () => { complete?.({ status: "approved" }) })
    expect(screen.queryByText(/Connected\. Return/)).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole("button", { name: "Connect" })).toBeEnabled())
    expect(vi.mocked(agentAccessClient.decide).mock.calls[0][2]?.aborted).toBe(true)
  })
  it("offers retry when the request cannot be loaded", async () => {
    vi.mocked(agentAccessClient.authorization).mockRejectedValueOnce(new Error("Code expired")).mockResolvedValue(authorization())
    render(<DeviceAuthorizationPage code="ABCD-EFGH" />)
    expect(await screen.findByRole("alert")).toHaveTextContent("Code expired")
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))
    await screen.findByRole("button", { name: "Connect" })
  })
})
