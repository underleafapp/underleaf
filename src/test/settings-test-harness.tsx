import { render, screen } from "@testing-library/react"
import type React from "react"
import { vi } from "vitest"

const routeSearchState = vi.hoisted(() => ({ section: undefined as string | undefined }))

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: any) => ({ options, useSearch: () => ({ section: routeSearchState.section }) }),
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

vi.mock("@/lib/utils", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/utils")>(),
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

import { Route, dayLabel } from "@/routes/settings"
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

export function createSettingsTestHarness() {
  const defaultUser = Object.freeze({ id: "user1", email: "test@test.com", name: "Test User", avatar_url: null, plan: "free" })
  const defaultSignOut = vi.fn()
  const defaultSetTheme = vi.fn()
  const defaultSetAnalyticsOptOut = vi.fn()
  const defaultUsageData = Object.freeze({
    history: Object.freeze([
      Object.freeze({ date: "2024-01-01", total: 10, free: 5, user: 5 }),
      Object.freeze({ date: "2024-01-02", total: 8, free: 3, user: 5 }),
    ]),
    today: Object.freeze({ totalUsed: 18, totalLimit: 100, totalRemaining: 82, freeUsed: 8, freeLimit: 50, freeRemaining: 42, userUsed: 10, userLimit: 50, userRemaining: 40 }),
  })

  const reset = () => {
    vi.clearAllMocks()
    routeSearchState.section = undefined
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
  }

  const renderPage = () => {
    const component = (Route.options as { component?: unknown }).component
    if (typeof component !== "function") throw new Error("Settings component not resolved")
    const SettingsComponent = component as React.ComponentType<any>
    return render(<SettingsComponent />)
  }

  const getSectionNavButtons = () => screen.getByRole("navigation").querySelectorAll("button")
  const useMobile = () => vi.mocked(useBreakpoint).mockReturnValue(true)
  const setRouteSection = (section?: "account" | "privacy" | "ai-usage" | "billing" | "agents") => {
    routeSearchState.section = section
  }

  return Object.freeze({
    Analytics,
    captureSentryException,
    createCheckoutSession,
    createPortalSession,
    dayLabel,
    defaultSetAnalyticsOptOut,
    defaultSetTheme,
    defaultSignOut,
    defaultUsageData,
    defaultUser,
    getSectionNavButtons,
    renderPage,
    reset,
    setRouteSection,
    toast,
    useAuth,
    useSubscription,
    useUsageHistory,
    useMobile,
  })
}
