import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, fireEvent } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { AccountSettings } from "./account-settings"

const { mockUseAuth, mockSignOut, mockCreateCheckout, mockCreatePortal, mockToast, mockCaptureSentry } = vi.hoisted(() => ({
  mockUseAuth: vi.fn(),
  mockSignOut: vi.fn().mockResolvedValue(undefined),
  mockCreateCheckout: vi.fn(),
  mockCreatePortal: vi.fn(),
  mockToast: { error: vi.fn(), success: vi.fn() },
  mockCaptureSentry: vi.fn(),
}))

vi.mock("@/lib/auth", () => ({
  useAuth: () => mockUseAuth(),
}))
vi.mock("@/lib/payments", () => ({
  createCheckoutSession: mockCreateCheckout,
  createPortalSession: mockCreatePortal,
}))
vi.mock("sonner", () => ({ toast: mockToast }))
vi.mock("@/lib/sentry", () => ({ captureSentryException: mockCaptureSentry }))

function renderAccount() {
  return render(
    <AccountSettings>
      <button type="button">open</button>
    </AccountSettings>,
  )
}

async function openMenu() {
  fireEvent.click(screen.getByText("open"))
}

function stubLocation(loc: any) {
  Object.defineProperty(globalThis, "location", { value: loc, configurable: true })
}

beforeEach(() => {
  vi.clearAllMocks()
  stubLocation({ href: "" })
  mockSignOut.mockResolvedValue(undefined)
  mockUseAuth.mockReturnValue({
    user: { id: "u1", email: "test@test.com", name: "Test", avatar_url: null, plan: "free" },
    signOut: mockSignOut,
  })
})

describe("AccountSettings", () => {
  it("renders nothing when there is no user", () => {
    mockUseAuth.mockReturnValue({ user: null, signOut: mockSignOut })
    const { container } = renderAccount()
    expect(container.textContent).toBe("")
  })

  it("shows the user's name, email and plan", async () => {
    renderAccount()
    await openMenu()
    expect(screen.getByText("test@test.com")).toBeDefined()
    expect(screen.getByText("Plan: free")).toBeDefined()
  })

  it("starts a checkout with the monthly plan", async () => {
    mockCreateCheckout.mockResolvedValue("https://dodo.test/checkout/x")

    renderAccount()
    await openMenu()
    await userEvent.click(screen.getByText("Start free trial"))
    await userEvent.click(screen.getByRole("button", { name: /7 days free, then ₹199\/mo/ }))

    expect(mockCreateCheckout).toHaveBeenCalledWith("monthly")
    expect(window.location.href).toBe("https://dodo.test/checkout/x")
  })

  it("shows a toast and reports to sentry when checkout creation fails", async () => {
    mockCreateCheckout.mockRejectedValue(new Error("no price"))
    renderAccount()
    await openMenu()
    await userEvent.click(screen.getByText("Start free trial"))
    await userEvent.click(screen.getByRole("button", { name: /7 days free, then ₹199\/mo/ }))

    expect(mockToast.error).toHaveBeenCalledWith("no price")
    expect(mockCaptureSentry).toHaveBeenCalled()
  })

  it("offers subscription management for premium users", async () => {
    mockUseAuth.mockReturnValue({
      user: { id: "u1", email: "test@test.com", name: "Test", avatar_url: null, plan: "premium" },
      signOut: mockSignOut,
    })
    mockCreatePortal.mockResolvedValue("https://dodo.test/portal/x")

    renderAccount()
    await openMenu()
    await userEvent.click(screen.getByText("Manage Subscription"))

    expect(mockCreatePortal).toHaveBeenCalled()
    expect(window.location.href).toBe("https://dodo.test/portal/x")
  })

  it("shows a toast when the billing portal fails", async () => {
    mockUseAuth.mockReturnValue({
      user: { id: "u1", email: "test@test.com", name: "Test", avatar_url: null, plan: "premium" },
      signOut: mockSignOut,
    })
    mockCreatePortal.mockRejectedValue(new Error("no customer"))
    renderAccount()
    await openMenu()
    await userEvent.click(screen.getByText("Manage Subscription"))

    expect(mockToast.error).toHaveBeenCalledWith("no customer")
    expect(mockCaptureSentry).toHaveBeenCalled()
  })

  it("requires typing DELETE before the delete button is enabled", async () => {
    renderAccount()
    await openMenu()
    await userEvent.click(screen.getByText("Delete Account"))

    const confirm = screen.getByPlaceholderText("DELETE") as HTMLInputElement
    const deleteBtn = screen.getByRole("button", { name: "Delete Account" })
    expect(deleteBtn).toHaveProperty("disabled", true)

    await userEvent.type(confirm, "DELETE")
    expect(deleteBtn).toHaveProperty("disabled", false)
  })

  it("deactivates the account, signs out and reloads on success", async () => {
    const reloadSpy = vi.fn()
    stubLocation({ reload: reloadSpy })
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok: true, json: () => Promise.resolve({}) } as any)

    renderAccount()
    await openMenu()
    await userEvent.click(screen.getByText("Delete Account"))
    await userEvent.type(screen.getByPlaceholderText("DELETE"), "DELETE")
    await userEvent.click(screen.getByRole("button", { name: "Delete Account" }))

    expect(fetchMock).toHaveBeenCalledWith("/api/auth/delete-account", expect.objectContaining({ method: "POST" }))
    expect(mockSignOut).toHaveBeenCalled()
    expect(reloadSpy).toHaveBeenCalled()
  })

  it("shows an error toast when the server rejects the deactivation", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok: false, json: () => Promise.resolve({ error: "nope" }) } as any)

    renderAccount()
    await openMenu()
    await userEvent.click(screen.getByText("Delete Account"))
    await userEvent.type(screen.getByPlaceholderText("DELETE"), "DELETE")
    await userEvent.click(screen.getByRole("button", { name: "Delete Account" }))

    expect(mockToast.error).toHaveBeenCalledWith("nope")
  })

  it("falls back to a generic message when the error body is unparseable", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok: false, json: () => Promise.reject(new SyntaxError("bad")) } as any)

    renderAccount()
    await openMenu()
    await userEvent.click(screen.getByText("Delete Account"))
    await userEvent.type(screen.getByPlaceholderText("DELETE"), "DELETE")
    await userEvent.click(screen.getByRole("button", { name: "Delete Account" }))

    expect(mockToast.error).toHaveBeenCalledWith("Unknown error")
  })

  it("reports network failures during deactivation", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("network down"))

    renderAccount()
    await openMenu()
    await userEvent.click(screen.getByText("Delete Account"))
    await userEvent.type(screen.getByPlaceholderText("DELETE"), "DELETE")
    await userEvent.click(screen.getByRole("button", { name: "Delete Account" }))

    expect(mockToast.error).toHaveBeenCalledWith("Failed to deactivate account")
    expect(mockCaptureSentry).toHaveBeenCalled()
  })
})
