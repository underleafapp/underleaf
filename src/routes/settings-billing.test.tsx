import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import {
  createSettingsTestHarness,
} from "@/test/settings-test-harness"

const harness = createSettingsTestHarness()

beforeEach(harness.reset)

describe("Billing section", () => {
  it("shows free plan info by default", () => {
    harness.renderPage()
    fireEvent.click(harness.getSectionNavButtons()[3])
    expect(screen.getByText("You are on the free plan")).toBeInTheDocument()
  })

  it("shows Premium plan for premium user", () => {
    vi.mocked(harness.useAuth).mockReturnValue({ user: { ...harness.defaultUser, plan: "premium" }, signOut: harness.defaultSignOut } as any)
    harness.renderPage()
    fireEvent.click(harness.getSectionNavButtons()[3])
    expect(screen.getAllByText("Premium").length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText("You have access to all Premium features")).toBeInTheDocument()
  })

  it("shows subscription details for premium user with subscription", () => {
    vi.mocked(harness.useAuth).mockReturnValue({ user: { ...harness.defaultUser, plan: "premium" }, signOut: harness.defaultSignOut } as any)
    vi.mocked(harness.useSubscription).mockReturnValue({
      data: {
        subscription: {
          id: "sub_1",
          dodoSubscriptionId: "dodo_1",
          status: "active",
          plan: "premium",
          currentPeriodStart: 1700000000,
          currentPeriodEnd: 1700086400,
          createdAt: 1690000000,
        },
      },
    } as any)
    harness.renderPage()
    fireEvent.click(harness.getSectionNavButtons()[3])
    expect(screen.getAllByText("active").length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText("Manage")).toBeInTheDocument()
  })

  it("shows upgrade options for free user", () => {
    harness.renderPage()
    fireEvent.click(harness.getSectionNavButtons()[3])
    expect(screen.getByText("Start free trial")).toBeInTheDocument()
    expect(screen.getByText("Current plan")).toBeInTheDocument()
  })

  it("redirects to the checkout URL when upgrading succeeds", async () => {
    harness.renderPage()
    fireEvent.click(harness.getSectionNavButtons()[3])
    await userEvent.click(screen.getByRole("button", { name: /start free trial/i }))
    await waitFor(() => {
      expect((window.location as any).href).toBe("https://checkout.example.com")
    })
  })

  it("shows a toast when checkout fails from the Billing section", async () => {
    vi.mocked(harness.createCheckoutSession).mockRejectedValue(new Error("no price found"))
    harness.renderPage()
    fireEvent.click(harness.getSectionNavButtons()[3])
    await userEvent.click(screen.getByRole("button", { name: /start free trial/i }))
    await waitFor(() => {
      expect(harness.toast.error).toHaveBeenCalledWith("Failed to start checkout. Please try again.")
    })
  })

  it("shows a toast and reports to sentry when the billing portal fails", async () => {
    vi.mocked(harness.useAuth).mockReturnValue({ user: { ...harness.defaultUser, plan: "premium" }, signOut: harness.defaultSignOut } as any)
    vi.mocked(harness.createPortalSession).mockRejectedValue(new Error("no customer"))
    harness.renderPage()
    await userEvent.click(screen.getByRole("button", { name: /manage/i }))
    await waitFor(() => {
      expect(harness.toast.error).toHaveBeenCalledWith("Failed to open subscription management. Please try again.")
      expect(harness.captureSentryException).toHaveBeenCalledWith(
        expect.any(Error),
        expect.objectContaining({ context: "settingsAccountPortal" }),
      )
    })
  })

  it("redirects to the portal URL on success", async () => {
    vi.mocked(harness.useAuth).mockReturnValue({ user: { ...harness.defaultUser, plan: "premium" }, signOut: harness.defaultSignOut } as any)
    vi.mocked(harness.useSubscription).mockReturnValue({
      data: { subscription: { id: "sub_1", dodoSubscriptionId: "dodo_1", status: "active", plan: "premium", currentPeriodStart: 1700000000, currentPeriodEnd: 1700086400, createdAt: 1690000000 } },
    } as any)
    harness.renderPage()
    fireEvent.click(harness.getSectionNavButtons()[3])
    await userEvent.click(screen.getByRole("button", { name: /manage/i }))
    await waitFor(() => {
      expect((window.location as any).href).toBe("https://portal.example.com")
    })
  })
})
