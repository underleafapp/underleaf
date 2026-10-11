import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, act, screen, fireEvent } from "@testing-library/react"

const mockRefreshUser = vi.fn()

vi.mock("@tanstack/react-router", () => ({
  createRootRoute: (options: any) => ({ options }),
  Outlet: () => <input data-testid="route-state" defaultValue="initial" />,
  useNavigate: () => vi.fn(),
}))

vi.mock("@/lib/auth", () => ({
  AuthProvider: ({ children }: any) => children,
  useAuth: () => ({ refreshUser: mockRefreshUser }),
}))

vi.mock("@/lib/desktop-env", () => ({ isDesktop: vi.fn(() => false), isMacOS: vi.fn(() => false) }))

vi.mock("cuelume", () => ({ bind: vi.fn() }))

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), info: vi.fn(), error: vi.fn(), loading: vi.fn(), dismiss: vi.fn() },
}))

vi.mock("@/components/error-boundary", () => ({ ErrorBoundary: ({ children }: any) => children }))
vi.mock("@/components/not-found", () => ({ NotFoundPage: () => null }))
vi.mock("@/components/offline-banner", () => ({ OfflineBanner: () => null }))
vi.mock("@/components/analytics-provider", () => ({ AnalyticsProvider: ({ children }: any) => children }))
vi.mock("@/components/ui/sonner", () => ({ Toaster: () => null }))
vi.mock("@/components/command-menu", () => ({
  CommandMenuProvider: ({ children, initialOpen }: any) => (
    <>
      {initialOpen ? <div data-testid="command-menu-open" /> : null}
      {children}
    </>
  ),
}))

import { Route } from "./__root"
import { toast } from "sonner"

const RootLayout = (Route as any).options.component

function setQuery(query: string) {
  window.history.replaceState({}, "", `${window.location.pathname}${query}`)
}

beforeEach(() => {
  vi.clearAllMocks()
  setQuery("")
})

afterEach(() => {
  vi.useRealTimers()
})

describe("__root CheckoutHandler", () => {
  it("renders without crashing for a plain visit", async () => {
    await act(async () => {
      render(<RootLayout />)
    })
    expect(mockRefreshUser).not.toHaveBeenCalled()
  })

  it("opens the command menu when requested before its deferred provider loads", async () => {
    render(<RootLayout />)

    await act(async () => {
      window.dispatchEvent(new Event("underleaf:command-menu-open"))
      await vi.dynamicImportSettled()
    })

    expect(screen.getByTestId("command-menu-open")).toBeInTheDocument()
  })

  it("celebrates an immediate premium upgrade and clears the query param", async () => {
    mockRefreshUser.mockResolvedValue({ plan: "premium" } as any)
    setQuery("?checkout=success")

    await act(async () => {
      render(<RootLayout />)
      await Promise.resolve()
    })

    expect(toast.success).toHaveBeenCalledWith(expect.stringContaining("Premium"))
    expect(window.location.search).not.toContain("checkout")
  })

  it("shows an info toast for a cancelled checkout and clears the param", async () => {
    setQuery("?checkout=cancelled")

    await act(async () => {
      render(<RootLayout />)
    })

    expect(toast.info).toHaveBeenCalledWith(expect.stringContaining("cancel"))
    expect(window.location.search).not.toContain("checkout")
  })

  it("polls until the plan upgrades, then cleans up", async () => {
    vi.useFakeTimers()
    mockRefreshUser
      .mockResolvedValueOnce({ plan: "free" } as any)
      .mockResolvedValueOnce({ plan: "free" } as any)
      .mockResolvedValueOnce({ plan: "premium" } as any)
    setQuery("?checkout=success")

    await act(async () => {
      render(<RootLayout />)
    })
    // initial poll -> free, schedules a retry
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000)
    })
    // second poll -> free, schedules another retry
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000)
    })
    // third poll -> premium, stops and cleans the param
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000)
    })

    expect(mockRefreshUser).toHaveBeenCalledTimes(3)
    expect(window.location.search).not.toContain("checkout")
  })

  it("gives up after max attempts and informs the user the upgrade is processing", async () => {
    vi.useFakeTimers()
    mockRefreshUser.mockResolvedValue({ plan: "free" } as any)
    setQuery("?checkout=success")

    await act(async () => {
      render(<RootLayout />)
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2 * 60 * 1000)
    })

    expect(toast.info).toHaveBeenCalledWith(expect.stringContaining("processing"))
    // Param cleaned even on timeout
    expect(window.location.search).not.toContain("checkout")
  })

  it("cleans the param when polling fails", async () => {
    mockRefreshUser.mockRejectedValue(new Error("network"))
    setQuery("?checkout=success")

    await act(async () => {
      render(<RootLayout />)
      await Promise.resolve()
    })

    expect(window.location.search).not.toContain("checkout")
  })
})


it('B01: deferred shell providers preserve the mounted route and its input state', async () => {
  render(<RootLayout />)
  fireEvent.change(screen.getByTestId('route-state'), { target: { value: 'unsaved editor state' } })
  await act(async () => {
    window.dispatchEvent(new Event('underleaf:command-menu-open'))
    window.dispatchEvent(new Event('underleaf:analytics-consent'))
    await vi.dynamicImportSettled()
  })
  expect(screen.getByTestId('route-state')).toHaveValue('unsaved editor state')
})
