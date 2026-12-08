import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, act, screen, fireEvent } from "@testing-library/react"

vi.mock("@tanstack/react-router", () => ({
  createRootRoute: (options: any) => ({ options }),
  Outlet: () => <input data-testid="route-state" defaultValue="initial" />,
  useNavigate: () => vi.fn(),
}))


vi.mock("cuelume", () => ({ bind: vi.fn() }))

vi.mock("@/components/error-boundary", () => ({ ErrorBoundary: ({ children }: any) => children }))
vi.mock("@/components/not-found", () => ({ NotFoundPage: () => null }))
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

const RootLayout = (Route as any).options.component

beforeEach(() => {
  vi.clearAllMocks()
})

afterEach(() => {
  vi.useRealTimers()
})

describe("__root layout", () => {
  it("renders without crashing for a plain visit", async () => {
    await act(async () => {
      render(<RootLayout />)
    })
    expect(screen.getByTestId("route-state")).toBeInTheDocument()
  })

  it("opens the command menu when requested before its deferred provider loads", async () => {
    render(<RootLayout />)

    await act(async () => {
      window.dispatchEvent(new Event("underleaf:command-menu-open"))
      await vi.dynamicImportSettled()
    })

    expect(screen.getByTestId("command-menu-open")).toBeInTheDocument()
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

it('reacts to runtime analytics consent toggles without losing mounted state', async () => {
  localStorage.setItem('underleaf:analytics-opt-out', 'true')
  render(<RootLayout />)
  fireEvent.change(screen.getByTestId('route-state'), { target: { value: 'draft' } })
  await act(async () => {
    localStorage.removeItem('underleaf:analytics-opt-out')
    window.dispatchEvent(new Event('underleaf:analytics-consent'))
    await vi.dynamicImportSettled()
  })
  expect(screen.getByTestId('route-state')).toHaveValue('draft')
  localStorage.clear()
})
