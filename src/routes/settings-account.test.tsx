import { beforeEach, describe, expect, it, vi } from "vitest"
import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import {
  createSettingsTestHarness,
} from "@/test/settings-test-harness"

const harness = createSettingsTestHarness()

beforeEach(harness.reset)

describe("Account section", () => {
  it("shows Account section by default with user info", () => {
    harness.renderPage()
    expect(screen.getByText("Test User")).toBeInTheDocument()
    expect(screen.getByText("test@test.com")).toBeInTheDocument()
    expect(screen.getByText("Plan: free")).toBeInTheDocument()
  })

  it("renders theme toggle buttons", () => {
    harness.renderPage()
    const sunBtn = screen.getByTitle("light")
    const moonBtn = screen.getByTitle("dark")
    const systemBtn = screen.getByTitle("system")
    expect(sunBtn).toBeInTheDocument()
    expect(moonBtn).toBeInTheDocument()
    expect(systemBtn).toBeInTheDocument()
  })

  it("switches theme when a theme button is clicked", async () => {
    harness.renderPage()
    const darkBtn = screen.getByTitle("dark")
    await userEvent.click(darkBtn)
    expect(harness.defaultSetTheme).toHaveBeenCalledWith("dark")
    expect(harness.Analytics.themeChanged).toHaveBeenCalledWith("dark")
  })

  it("renders sign out button", () => {
    harness.renderPage()
    expect(screen.getAllByText("Sign out").length).toBeGreaterThanOrEqual(1)
  })

  it("calls signOut and reloads when sign out is clicked", async () => {
    const reload = vi.fn()
    Object.defineProperty(window, "location", {
      value: { reload, href: "https://example.com/settings" },
      writable: true,
    })
    harness.renderPage()
    await userEvent.click(screen.getByRole("button", { name: /sign out/i }))
    expect(harness.defaultSignOut).toHaveBeenCalled()
    expect(reload).toHaveBeenCalled()
  })

  describe("Premium badge", () => {
    it("shows Premium badge when user plan is premium", () => {
      vi.mocked(harness.useAuth).mockReturnValue({ user: { ...harness.defaultUser, plan: "premium" }, signOut: harness.defaultSignOut } as any)
      harness.renderPage()
      expect(screen.getByText("Premium")).toBeInTheDocument()
      expect(screen.queryByText("Plan: free")).not.toBeInTheDocument()
    })

    it("shows Plan label when user plan is free", () => {
      harness.renderPage()
      expect(screen.getByText("Plan: free")).toBeInTheDocument()
    })
  })

  describe("Delete account dialog", () => {
    const deleteAccountBtn = () => screen.getAllByText("Delete Account").at(-1) as HTMLElement
    const deleteBtn = () => screen.getByRole("button", { name: /^delete$/i })

    it("opens delete dialog when Delete button is clicked", async () => {
      harness.renderPage()
      await userEvent.click(deleteBtn())
      expect(deleteAccountBtn()).toBeInTheDocument()
      expect(screen.getByPlaceholderText("DELETE")).toBeInTheDocument()
    })

    it("closes delete dialog when Cancel is clicked", async () => {
      harness.renderPage()
      await userEvent.click(deleteBtn())
      expect(deleteAccountBtn()).toBeInTheDocument()
      await userEvent.click(screen.getByText("Cancel"))
      expect(screen.queryByPlaceholderText("DELETE")).not.toBeInTheDocument()
    })

    it("disables delete button until DELETE is typed", async () => {
      harness.renderPage()
      await userEvent.click(deleteBtn())
      const btn = deleteAccountBtn().closest("button")!
      expect(btn).toBeDisabled()
      const input = screen.getByPlaceholderText("DELETE")
      await userEvent.type(input, "DELETE")
      expect(btn).not.toBeDisabled()
    })

    it("calls fetch to deactivate account and signs out on success", async () => {
      const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok: true } as any)
      const reload = vi.fn()
      Object.defineProperty(window, "location", {
        value: { reload, href: "https://example.com/settings" },
        writable: true,
      })
      harness.renderPage()
      await userEvent.click(deleteBtn())
      const input = screen.getByPlaceholderText("DELETE")
      await userEvent.type(input, "DELETE")
      await userEvent.click(deleteAccountBtn())
      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledWith("/api/auth/delete-account", expect.objectContaining({ method: "POST" }))
        expect(harness.toast.success).toHaveBeenCalled()
        expect(harness.defaultSignOut).toHaveBeenCalled()
        expect(reload).toHaveBeenCalled()
      })
    })

    it("shows error toast when delete account fails", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok: false, json: () => Promise.resolve({ error: "Something went wrong" }) } as any)
      harness.renderPage()
      await userEvent.click(deleteBtn())
      const input = screen.getByPlaceholderText("DELETE")
      await userEvent.type(input, "DELETE")
      await userEvent.click(deleteAccountBtn())
      await waitFor(() => {
        expect(harness.toast.error).toHaveBeenCalledWith("Failed to deactivate account")
      })
    })

    it("falls back to a generic message when the delete error body is unparseable", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok: false, json: () => Promise.reject(new SyntaxError("bad")) } as any)
      harness.renderPage()
      await userEvent.click(deleteBtn())
      const input = screen.getByPlaceholderText("DELETE")
      await userEvent.type(input, "DELETE")
      await userEvent.click(deleteAccountBtn())
      await waitFor(() => {
        expect(harness.toast.error).toHaveBeenCalledWith("Failed to deactivate account")
      })
    })

    it("reports network failures during deactivation", async () => {
      vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("network down"))
      harness.renderPage()
      await userEvent.click(deleteBtn())
      const input = screen.getByPlaceholderText("DELETE")
      await userEvent.type(input, "DELETE")
      await userEvent.click(deleteAccountBtn())
      await waitFor(() => {
        expect(harness.toast.error).toHaveBeenCalledWith("Failed to deactivate account")
        expect(harness.captureSentryException).toHaveBeenCalledWith(
          expect.any(Error),
          expect.objectContaining({ context: "settingsDeleteAccount" }),
        )
      })
    })
  })

  describe("Account section edge cases", () => {
    it("returns null when user is null", () => {
      vi.mocked(harness.useAuth).mockReturnValue({ user: null, signOut: harness.defaultSignOut } as any)
      const { container } = harness.renderPage()
      expect(container.querySelector('[data-testid="icon-sun"]')).not.toBeInTheDocument()
    })

    it("shows user initial when no avatar_url", () => {
      harness.renderPage()
      expect(screen.getByText("T")).toBeInTheDocument()
    })

    it("shows avatar image when avatar_url is present", () => {
      vi.mocked(harness.useAuth).mockReturnValue({ user: { ...harness.defaultUser, avatar_url: "https://example.com/avatar.png" }, signOut: harness.defaultSignOut } as any)
      harness.renderPage()
      const img = screen.getByAltText("Test User")
      expect(img).toHaveAttribute("src", "https://example.com/avatar.png")
    })

    it("shows subscription Manage button for premium users", () => {
      vi.mocked(harness.useAuth).mockReturnValue({ user: { ...harness.defaultUser, plan: "premium" }, signOut: harness.defaultSignOut } as any)
      harness.renderPage()
      expect(screen.getByText("Manage")).toBeInTheDocument()
      expect(screen.queryByText("Start free trial")).not.toBeInTheDocument()
    })

    it("shows Start free trial button for free users", () => {
      harness.renderPage()
      expect(screen.getByText("Start free trial")).toBeInTheDocument()
    })

    it("shows premium warning in delete dialog for premium users", async () => {
      vi.mocked(harness.useAuth).mockReturnValue({ user: { ...harness.defaultUser, plan: "premium" }, signOut: harness.defaultSignOut } as any)
      harness.renderPage()
      await userEvent.click(screen.getByText("Delete"))
      expect(screen.getByText(/active subscription/)).toBeInTheDocument()
    })
  })

  it("shows a toast and reports to sentry when checkout fails from the Account section", async () => {
    vi.mocked(harness.createCheckoutSession).mockRejectedValue(new Error("no price found"))
    harness.renderPage()
    await userEvent.click(screen.getByRole("button", { name: /start free trial/i }))
    await waitFor(() => {
      expect(harness.toast.error).toHaveBeenCalledWith("Failed to start checkout. Please try again.")
      expect(harness.captureSentryException).toHaveBeenCalledWith(
        expect.any(Error),
        expect.objectContaining({ context: "settingsAccountUpgrade" }),
      )
    })
  })
})
