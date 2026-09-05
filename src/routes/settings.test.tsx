import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest"
import { render, screen, fireEvent, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type React from "react"

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: any) => ({ options }),
  Link: ({ children, to, ...props }: any) => <a href={to} {...props}>{children}</a>,
  lazyRouteComponent: (fn: any) => fn,
}))

vi.mock("@/lib/auth", () => ({
  useAuth: vi.fn(),
}))

vi.mock("@/lib/theme-provider", () => ({
  useTheme: vi.fn(),
}))


vi.mock("@/hooks/use-analytics-consent", () => ({
  useAnalyticsConsent: vi.fn(),
}))

vi.mock("@/hooks/use-usage-history", () => ({
  useUsageHistory: vi.fn(),
}))

vi.mock("@/hooks/use-subscription", () => ({
  useSubscription: vi.fn(),
}))

vi.mock("@/lib/payments", () => ({
  createCheckoutSession: vi.fn(),
  createPortalSession: vi.fn(),
}))

vi.mock("@/lib/sentry", () => ({
  captureSentryException: vi.fn(),
}))

vi.mock("@/lib/analytics", () => ({
  Analytics: { themeChanged: vi.fn() },
}))

vi.mock("@/lib/use-media-query", () => ({
  useBreakpoint: vi.fn(),
}))

vi.mock("@/lib/utils", () => ({
  cn: (...args: any[]) => args.filter(Boolean).join(" "),
}))

vi.mock("recharts", () => ({
  BarChart: ({ children }: any) => <div data-testid="bar-chart">{children}</div>,
  Bar: () => <div data-testid="bar" />,
  XAxis: () => <div data-testid="x-axis" />,
  YAxis: () => <div data-testid="y-axis" />,
  Tooltip: () => <div data-testid="tooltip" />,
  CartesianGrid: () => <div data-testid="grid" />,
  ResponsiveContainer: ({ children }: any) => <div data-testid="responsive-container">{children}</div>,
}))

vi.mock("@phosphor-icons/react", () => {
  const createIcon = (name: string) => () => <svg data-testid={`icon-${name}`} />
  return {
    SunIcon: createIcon("sun"),
    MoonIcon: createIcon("moon"),
    MonitorIcon: createIcon("monitor"),
    SignOutIcon: createIcon("sign-out"),
    TrashIcon: createIcon("trash"),
    SpinnerGapIcon: createIcon("spinner"),
    ArrowLeftIcon: createIcon("arrow-left"),
    ShieldIcon: createIcon("shield"),
    CreditCardIcon: createIcon("credit-card"),
    UserCircleIcon: createIcon("user-circle"),
    RobotIcon: createIcon("robot"),
    CheckIcon: createIcon("check"),
    ListIcon: createIcon("list"),
    IconContext: { Provider: ({ children }: any) => <>{children}</> },
  }
})

vi.mock("@/components/ui/button", () => ({
  Button: ({ children, onClick, disabled, ...props }: any) => (
    <button onClick={onClick} disabled={disabled} {...props}>{children}</button>
  ),
}))

vi.mock("@/components/ui/input", () => ({
  Input: (props: any) => <input {...props} />,
}))

vi.mock("@/components/ui/label", () => ({
  Label: ({ children, ...props }: any) => <label {...props}>{children}</label>,
}))

vi.mock("@/components/ui/avatar", () => ({
  Avatar: ({ children }: any) => <div>{children}</div>,
  AvatarImage: (props: any) => <img {...props} />,
  AvatarFallback: ({ children }: any) => <span>{children}</span>,
}))

vi.mock("@/components/ui/sheet", () => ({
  Sheet: ({ children }: any) => <div>{children}</div>,
  SheetContent: ({ children }: any) => <div>{children}</div>,
}))

vi.mock("@/components/ui/sonner", () => ({ Toaster: () => null }))

vi.mock("motion/react", () => ({
  motion: {
    div: ({ children, ...props }: any) => <div {...props}>{children}</div>,
  },
  AnimatePresence: ({ children }: any) => <>{children}</>,
}))

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}))

import { Route, dayLabel } from "./settings"
import { useAuth } from "@/lib/auth"
import { useTheme } from "@/lib/theme-provider"

import { useAnalyticsConsent } from "@/hooks/use-analytics-consent"
import { useUsageHistory } from "@/hooks/use-usage-history"
import { useSubscription } from "@/hooks/use-subscription"
import { useBreakpoint } from "@/lib/use-media-query"
import { createCheckoutSession, createPortalSession } from "@/lib/payments"
import { captureSentryException } from "@/lib/sentry"
import { Analytics } from "@/lib/analytics"
import { toast } from "sonner"

const defaultUser = { id: "user1", email: "test@test.com", name: "Test User", avatar_url: null, plan: "free" }
const defaultSignOut = vi.fn()
const defaultSetTheme = vi.fn()
const defaultSetAnalyticsOptOut = vi.fn()
const defaultUsageData = {
  history: [
    { date: "2024-01-01", total: 10, free: 5, user: 5 },
    { date: "2024-01-02", total: 8, free: 3, user: 5 },
  ],
  today: { totalUsed: 18, totalLimit: 100, totalRemaining: 82, freeUsed: 8, freeLimit: 50, freeRemaining: 42, userUsed: 10, userLimit: 50, userRemaining: 40 },
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(useAuth).mockReturnValue({ user: defaultUser, signOut: defaultSignOut } as any)
  vi.mocked(useTheme).mockReturnValue({ theme: "light", setTheme: defaultSetTheme } as any)
  vi.mocked(useAnalyticsConsent).mockReturnValue({ analyticsOptedOut: false, setAnalyticsOptOut: defaultSetAnalyticsOptOut })
  vi.mocked(useUsageHistory).mockReturnValue({ data: defaultUsageData, isLoading: false, isError: false } as any)
  vi.mocked(useSubscription).mockReturnValue({ data: null } as any)
  vi.mocked(useBreakpoint).mockReturnValue(false)
  vi.mocked(createCheckoutSession).mockResolvedValue("https://checkout.example.com")
  vi.mocked(createPortalSession).mockResolvedValue("https://portal.example.com")

  Object.defineProperty(window, "location", {
    value: { href: "https://example.com/settings", reload: vi.fn() },
    writable: true,
  })
})

let _SettingsComponent: React.ComponentType<any> | null = null

function renderPage() {
  const C = _SettingsComponent
  if (!C) {
    throw new Error("Settings component not resolved")
  }
  return render(<C />)
}

beforeAll(async () => {
  const raw = (Route.options as any).component
  if (typeof raw === "function") {
    try {
      const res = raw()
      if (res && typeof res.then === "function") {
        const resolved = await res
        _SettingsComponent = resolved?.component || resolved?.default || resolved || raw
      } else {
        _SettingsComponent = raw
      }
    } catch {
      _SettingsComponent = raw
    }
  } else {
    _SettingsComponent = raw
  }
})

function getSectionNavButtons() {
  const nav = screen.getByRole("navigation")
  return nav.querySelectorAll("button")
}

describe("SettingsPage", () => {
  it("renders settings tabs in place of the app sidebar", () => {
    renderPage()
    expect(screen.queryByTestId("app-sidebar")).not.toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Back to documents" })).toHaveAttribute("href", "/home")
    const navButtons = getSectionNavButtons()
    expect(navButtons.length).toBe(4)
    expect(navButtons[0]).toHaveTextContent("Account")
    expect(navButtons[1]).toHaveTextContent("Privacy")
    expect(navButtons[2]).toHaveTextContent("AI & Usage")
    expect(navButtons[3]).toHaveTextContent("Billing")
  })

  it("shows Account section by default with user info", () => {
    renderPage()
    expect(screen.getByText("Test User")).toBeInTheDocument()
    expect(screen.getByText("test@test.com")).toBeInTheDocument()
    expect(screen.getByText("Plan: free")).toBeInTheDocument()
  })

  it("renders theme toggle buttons", () => {
    renderPage()
    const sunBtn = screen.getByTitle("light")
    const moonBtn = screen.getByTitle("dark")
    const systemBtn = screen.getByTitle("system")
    expect(sunBtn).toBeInTheDocument()
    expect(moonBtn).toBeInTheDocument()
    expect(systemBtn).toBeInTheDocument()
  })

  it("switches theme when a theme button is clicked", async () => {
    renderPage()
    const darkBtn = screen.getByTitle("dark")
    await userEvent.click(darkBtn)
    expect(defaultSetTheme).toHaveBeenCalledWith("dark")
    expect(Analytics.themeChanged).toHaveBeenCalledWith("dark")
  })

  it("renders sign out button", () => {
    renderPage()
    expect(screen.getAllByText("Sign out").length).toBeGreaterThanOrEqual(1)
  })

  it("calls signOut and reloads when sign out is clicked", async () => {
    const reload = vi.fn()
    Object.defineProperty(window, "location", {
      value: { reload, href: "https://example.com/settings" },
      writable: true,
    })
    renderPage()
    await userEvent.click(screen.getByRole("button", { name: /sign out/i }))
    expect(defaultSignOut).toHaveBeenCalled()
    expect(reload).toHaveBeenCalled()
  })

  it("switches section when a nav button is clicked", async () => {
    renderPage()
    const navButtons = getSectionNavButtons()
    await userEvent.click(navButtons[2])
    expect(screen.getByText("AI Usage")).toBeInTheDocument()
  })

  describe("Privacy section", () => {
    it("toggles analytics opt-out", async () => {
      renderPage()
      fireEvent.click(getSectionNavButtons()[1])
      const switches = screen.getAllByRole("switch")
      await userEvent.click(switches[0])
      expect(defaultSetAnalyticsOptOut).toHaveBeenCalledWith(true)
    })

    it("renders privacy policy link", () => {
      renderPage()
      fireEvent.click(getSectionNavButtons()[1])
      expect(screen.getByText(/Read our privacy policy/)).toBeInTheDocument()
    })
  })

  describe("AI & Usage section", () => {
    it("renders with usage data showing chart", () => {
      renderPage()
      fireEvent.click(getSectionNavButtons()[2])
      expect(screen.getByTestId("bar-chart")).toBeInTheDocument()
      expect(screen.getByRole("img", { name: "Your AI usage over the last 7 days" })).toBeInTheDocument()
      expect(screen.getByTestId("responsive-container")).toBeInTheDocument()
      expect(screen.getByTestId("grid")).toBeInTheDocument()
      expect(screen.getByTestId("x-axis")).toBeInTheDocument()
      expect(screen.getByTestId("y-axis")).toBeInTheDocument()
      expect(screen.getByTestId("tooltip")).toBeInTheDocument()
      expect(screen.getByText(/^Today:/)).toBeInTheDocument()
    })

    it("shows loading spinner when isLoading is true", () => {
      vi.mocked(useUsageHistory).mockReturnValue({ data: undefined, isLoading: true, isError: false } as any)
      renderPage()
      fireEvent.click(getSectionNavButtons()[2])
      expect(screen.getByTestId("icon-spinner")).toBeInTheDocument()
    })

    it("shows error state when isError is true", () => {
      vi.mocked(useUsageHistory).mockReturnValue({ data: undefined, isLoading: false, isError: true } as any)
      renderPage()
      fireEvent.click(getSectionNavButtons()[2])
      expect(screen.getByText("Failed to load usage data.")).toBeInTheDocument()
    })

    it("shows empty state when history is empty", () => {
      vi.mocked(useUsageHistory).mockReturnValue({
        data: { history: [], today: { totalUsed: 0, totalLimit: 100, totalRemaining: 100, freeUsed: 0, freeLimit: 50, freeRemaining: 50, userUsed: 0, userLimit: 50, userRemaining: 50 } },
        isLoading: false,
        isError: false,
      } as any)
      renderPage()
      fireEvent.click(getSectionNavButtons()[2])
      expect(screen.getByText("No usage data yet.")).toBeInTheDocument()
    })

    it("shows empty state when history has only platform-wide rows", () => {
      vi.mocked(useUsageHistory).mockReturnValue({
        data: {
          history: [
            { date: "2024-01-01", total: 10, free: 5, user: 0 },
            { date: "2024-01-02", total: 8, free: 3, user: 0 },
          ],
          today: { totalUsed: 18, totalLimit: 100, totalRemaining: 82, freeUsed: 8, freeLimit: 50, freeRemaining: 42, userUsed: 0, userLimit: 50, userRemaining: 50 },
        },
        isLoading: false,
        isError: false,
      } as any)
      renderPage()
      fireEvent.click(getSectionNavButtons()[2])
      expect(screen.getByText("No usage data yet.")).toBeInTheDocument()
      expect(screen.queryByTestId("bar-chart")).not.toBeInTheDocument()
    })
  })

  describe("Billing section", () => {
    it("shows free plan info by default", () => {
      renderPage()
      fireEvent.click(getSectionNavButtons()[3])
      expect(screen.getByText("You are on the free plan")).toBeInTheDocument()
    })

    it("shows Premium plan for premium user", () => {
      vi.mocked(useAuth).mockReturnValue({ user: { ...defaultUser, plan: "premium" }, signOut: defaultSignOut } as any)
      renderPage()
      fireEvent.click(getSectionNavButtons()[3])
      expect(screen.getAllByText("Premium").length).toBeGreaterThanOrEqual(1)
      expect(screen.getByText("You have access to all Premium features")).toBeInTheDocument()
    })

    it("shows subscription details for premium user with subscription", () => {
      vi.mocked(useAuth).mockReturnValue({ user: { ...defaultUser, plan: "premium" }, signOut: defaultSignOut } as any)
      vi.mocked(useSubscription).mockReturnValue({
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
      renderPage()
      fireEvent.click(getSectionNavButtons()[3])
      expect(screen.getAllByText("active").length).toBeGreaterThanOrEqual(1)
      expect(screen.getByText("Manage")).toBeInTheDocument()
    })

    it("shows upgrade options for free user", () => {
      renderPage()
      fireEvent.click(getSectionNavButtons()[3])
      expect(screen.getByText("Start free trial")).toBeInTheDocument()
      expect(screen.getByText("Current plan")).toBeInTheDocument()
    })

    it("redirects to the checkout URL when upgrading succeeds", async () => {
      renderPage()
      fireEvent.click(getSectionNavButtons()[3])
      await userEvent.click(screen.getByRole("button", { name: /start free trial/i }))
      await waitFor(() => {
        expect((window.location as any).href).toBe("https://checkout.example.com")
      })
    })

    it("shows a toast and reports to sentry when checkout fails from the Account section", async () => {
      vi.mocked(createCheckoutSession).mockRejectedValue(new Error("no price found"))
      renderPage()
      await userEvent.click(screen.getByRole("button", { name: /start free trial/i }))
      await waitFor(() => {
        expect(toast.error).toHaveBeenCalledWith("no price found")
        expect(captureSentryException).toHaveBeenCalledWith(
          expect.any(Error),
          expect.objectContaining({ context: "settingsAccountUpgrade" }),
        )
      })
    })

    it("shows a toast when checkout fails from the Billing section", async () => {
      vi.mocked(createCheckoutSession).mockRejectedValue(new Error("no price found"))
      renderPage()
      fireEvent.click(getSectionNavButtons()[3])
      await userEvent.click(screen.getByRole("button", { name: /start free trial/i }))
      await waitFor(() => {
        expect(toast.error).toHaveBeenCalledWith("no price found")
      })
    })

    it("shows a toast and reports to sentry when the billing portal fails", async () => {
      vi.mocked(useAuth).mockReturnValue({ user: { ...defaultUser, plan: "premium" }, signOut: defaultSignOut } as any)
      vi.mocked(createPortalSession).mockRejectedValue(new Error("no customer"))
      renderPage()
      await userEvent.click(screen.getByRole("button", { name: /manage/i }))
      await waitFor(() => {
        expect(toast.error).toHaveBeenCalledWith("no customer")
        expect(captureSentryException).toHaveBeenCalledWith(
          expect.any(Error),
          expect.objectContaining({ context: "settingsAccountPortal" }),
        )
      })
    })

    it("redirects to the portal URL on success", async () => {
      vi.mocked(useAuth).mockReturnValue({ user: { ...defaultUser, plan: "premium" }, signOut: defaultSignOut } as any)
      vi.mocked(useSubscription).mockReturnValue({
        data: { subscription: { id: "sub_1", dodoSubscriptionId: "dodo_1", status: "active", plan: "premium", currentPeriodStart: 1700000000, currentPeriodEnd: 1700086400, createdAt: 1690000000 } },
      } as any)
      renderPage()
      fireEvent.click(getSectionNavButtons()[3])
      await userEvent.click(screen.getByRole("button", { name: /manage/i }))
      await waitFor(() => {
        expect((window.location as any).href).toBe("https://portal.example.com")
      })
    })
  })

  describe("Premium badge", () => {
    it("shows Premium badge when user plan is premium", () => {
      vi.mocked(useAuth).mockReturnValue({ user: { ...defaultUser, plan: "premium" }, signOut: defaultSignOut } as any)
      renderPage()
      expect(screen.getByText("Premium")).toBeInTheDocument()
      expect(screen.queryByText("Plan: free")).not.toBeInTheDocument()
    })

    it("shows Plan label when user plan is free", () => {
      renderPage()
      expect(screen.getByText("Plan: free")).toBeInTheDocument()
    })
  })

  describe("Mobile layout", () => {
    it("shows section nav on mobile when no drilldown", () => {
      vi.mocked(useBreakpoint).mockReturnValue(true)
      renderPage()
      expect(screen.getByText("Account")).toBeInTheDocument()
      expect(screen.getByText("Privacy")).toBeInTheDocument()
      expect(screen.getByText("AI & Usage")).toBeInTheDocument()
      expect(screen.getByText("Billing")).toBeInTheDocument()
    })

    it("shows a top-level back button on mobile", () => {
      vi.mocked(useBreakpoint).mockReturnValue(true)
      renderPage()
      expect(screen.getByRole("link", { name: "Back to documents" })).toHaveAttribute("href", "/home")
    })

    it("drills down to section content when a nav item is clicked on mobile", async () => {
      vi.mocked(useBreakpoint).mockReturnValue(true)
      renderPage()
      await userEvent.click(screen.getByText("AI & Usage"))
      expect(screen.getByText("AI & Usage")).toBeInTheDocument()
      expect(screen.getByLabelText("Back to settings")).toBeInTheDocument()
    })

    it("goes back from drilldown when back button is clicked", async () => {
      vi.mocked(useBreakpoint).mockReturnValue(true)
      renderPage()
      await userEvent.click(screen.getByText("Privacy"))
      expect(screen.getByLabelText("Back to settings")).toBeInTheDocument()
      await userEvent.click(screen.getByLabelText("Back to settings"))
      expect(screen.getByText("Account")).toBeInTheDocument()
      expect(screen.getByText("Privacy")).toBeInTheDocument()
      expect(screen.getByText("AI & Usage")).toBeInTheDocument()
      expect(screen.getByText("Billing")).toBeInTheDocument()
    })
  })

  describe("Delete account dialog", () => {
    const deleteAccountBtn = () => screen.getAllByText("Delete Account").at(-1) as HTMLElement
    const deleteBtn = () => screen.getByRole("button", { name: /^delete$/i })

    it("opens delete dialog when Delete button is clicked", async () => {
      renderPage()
      await userEvent.click(deleteBtn())
      expect(deleteAccountBtn()).toBeInTheDocument()
      expect(screen.getByPlaceholderText("DELETE")).toBeInTheDocument()
    })

    it("closes delete dialog when Cancel is clicked", async () => {
      renderPage()
      await userEvent.click(deleteBtn())
      expect(deleteAccountBtn()).toBeInTheDocument()
      await userEvent.click(screen.getByText("Cancel"))
      expect(screen.queryByPlaceholderText("DELETE")).not.toBeInTheDocument()
    })

    it("disables delete button until DELETE is typed", async () => {
      renderPage()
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
      renderPage()
      await userEvent.click(deleteBtn())
      const input = screen.getByPlaceholderText("DELETE")
      await userEvent.type(input, "DELETE")
      await userEvent.click(deleteAccountBtn())
      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledWith("/api/auth/delete-account", expect.objectContaining({ method: "POST" }))
        expect(toast.success).toHaveBeenCalled()
        expect(defaultSignOut).toHaveBeenCalled()
        expect(reload).toHaveBeenCalled()
      })
    })

    it("shows error toast when delete account fails", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok: false, json: () => Promise.resolve({ error: "Something went wrong" }) } as any)
      renderPage()
      await userEvent.click(deleteBtn())
      const input = screen.getByPlaceholderText("DELETE")
      await userEvent.type(input, "DELETE")
      await userEvent.click(deleteAccountBtn())
      await waitFor(() => {
        expect(toast.error).toHaveBeenCalledWith("Something went wrong")
      })
    })

    it("falls back to a generic message when the delete error body is unparseable", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok: false, json: () => Promise.reject(new SyntaxError("bad")) } as any)
      renderPage()
      await userEvent.click(deleteBtn())
      const input = screen.getByPlaceholderText("DELETE")
      await userEvent.type(input, "DELETE")
      await userEvent.click(deleteAccountBtn())
      await waitFor(() => {
        expect(toast.error).toHaveBeenCalledWith("Unknown error")
      })
    })

    it("reports network failures during deactivation", async () => {
      vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("network down"))
      renderPage()
      await userEvent.click(deleteBtn())
      const input = screen.getByPlaceholderText("DELETE")
      await userEvent.type(input, "DELETE")
      await userEvent.click(deleteAccountBtn())
      await waitFor(() => {
        expect(toast.error).toHaveBeenCalledWith("Failed to deactivate account")
        expect(captureSentryException).toHaveBeenCalledWith(
          expect.any(Error),
          expect.objectContaining({ context: "settingsDeleteAccount" }),
        )
      })
    })
  })

  describe("Account section edge cases", () => {
    it("returns null when user is null", () => {
      vi.mocked(useAuth).mockReturnValue({ user: null, signOut: defaultSignOut } as any)
      const { container } = renderPage()
      expect(container.querySelector('[data-testid="icon-sun"]')).not.toBeInTheDocument()
    })

    it("shows user initial when no avatar_url", () => {
      renderPage()
      expect(screen.getByText("T")).toBeInTheDocument()
    })

    it("shows avatar image when avatar_url is present", () => {
      vi.mocked(useAuth).mockReturnValue({ user: { ...defaultUser, avatar_url: "https://example.com/avatar.png" }, signOut: defaultSignOut } as any)
      renderPage()
      const img = screen.getByAltText("Test User")
      expect(img).toHaveAttribute("src", "https://example.com/avatar.png")
    })

    it("shows subscription Manage button for premium users", () => {
      vi.mocked(useAuth).mockReturnValue({ user: { ...defaultUser, plan: "premium" }, signOut: defaultSignOut } as any)
      renderPage()
      expect(screen.getByText("Manage")).toBeInTheDocument()
      expect(screen.queryByText("Start free trial")).not.toBeInTheDocument()
    })

    it("shows Start free trial button for free users", () => {
      renderPage()
      expect(screen.getByText("Start free trial")).toBeInTheDocument()
    })

    it("shows premium warning in delete dialog for premium users", async () => {
      vi.mocked(useAuth).mockReturnValue({ user: { ...defaultUser, plan: "premium" }, signOut: defaultSignOut } as any)
      renderPage()
      await userEvent.click(screen.getByText("Delete"))
      expect(screen.getByText(/active subscription/)).toBeInTheDocument()
    })
  })

  describe("dayLabel", () => {
    it("formats ISO week labels as W<week>", () => {
      expect(dayLabel("2024-W23")).toBe("W23")
    })

    it("formats calendar dates as a short weekday in UTC", () => {
      expect(dayLabel("2024-01-01")).toBe("Mon")
    })

    it("returns the raw value for unparseable dates", () => {
      expect(dayLabel("garbage")).toBe("garbage")
      expect(dayLabel("not-a-date")).toBe("not-a-date")
    })
  })
})
