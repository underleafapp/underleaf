import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { AppSidebar } from "./app-sidebar"
import type { ReactNode } from "react"

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  pathname: "/home",
  setTheme: vi.fn(),
  signOut: vi.fn().mockResolvedValue(undefined),
  user: {
    id: "u1",
    name: "Jane Doe",
    email: "jane@example.com",
    avatar_url: null,
    plan: "free",
  },
  loadDraftMetas: vi.fn().mockResolvedValue([
    { id: "d1", title: "Project Proposal", updatedAt: 100, blockCount: 2 },
    { id: "d2", title: "Meeting Notes", updatedAt: 200, blockCount: 0 },
  ]),
  userIsNull: false,
  checkoutUrl: "https://checkout.example.com",
  locationHref: "",
  desktopEnv: false,
}))

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => mocks.navigate,
  useLocation: () => ({ pathname: mocks.pathname }),
}))

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: mocks.userIsNull ? null : mocks.user, signOut: mocks.signOut }),
}))

vi.mock("@/lib/theme-provider", () => ({
  ThemeProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  useTheme: () => ({ theme: "light", setTheme: mocks.setTheme }),
}))

vi.mock("@/lib/draft-storage", () => ({
  loadDraftMetas: mocks.loadDraftMetas,
}))

vi.mock("@/lib/help-content", () => ({
  guides: [
    { slug: "getting-started", title: "Getting Started", description: "Learn the basics" },
    { slug: "block-types", title: "Block Types", description: "All available blocks" },
  ],
}))

vi.mock("@/lib/sentry", () => ({
  captureSentryException: vi.fn(),
}))

vi.mock("@/lib/payments", () => ({
  createCheckoutSession: vi.fn().mockResolvedValue(mocks.checkoutUrl),
}))

vi.mock("@/lib/analytics", () => ({
  Analytics: { upgradeClicked: vi.fn() },
}))

vi.mock("@/lib/desktop-env", () => ({
  isDesktop: () => mocks.desktopEnv,
  isMacOS: () => false,
}))

vi.mock("sonner", () => ({
  toast: { error: vi.fn() },
}))

vi.mock("@/components/sign-in-dialog", () => ({
  SignInDialog: ({ open }: { open: boolean }) => <div data-testid="signin-dialog" data-open={open} />,
}))

function renderSidebar(children: ReactNode = <div>content</div>) {
  const onClose = vi.fn()
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <AppSidebar onClose={onClose}>{children}</AppSidebar>
    </QueryClientProvider>,
  )
  return { onClose, queryClient }
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.pathname = "/home"
  mocks.userIsNull = false
  mocks.user.id = "u1"
  mocks.user.name = "Jane Doe"
  mocks.user.email = "jane@example.com"
  mocks.user.avatar_url = null
  mocks.user.plan = "free"
  mocks.locationHref = ""
  mocks.desktopEnv = false
})

afterEach(cleanup)

describe("AppSidebar", () => {
  it("renders the brand and nav items", () => {
    renderSidebar()
    expect(screen.getByText("Underleaf")).toBeDefined()
    expect(screen.getByRole("button", { name: /Home/i })).toBeDefined()
    expect(screen.getByRole("button", { name: /Help Center/i })).toBeDefined()
    expect(screen.getByRole("button", { name: /Settings/i })).toBeDefined()
    expect(screen.getByRole("button", { name: /Privacy/i })).toBeDefined()
  })

  it("hides the Home nav item on desktop", () => {
    mocks.desktopEnv = true
    renderSidebar()
    expect(screen.queryByRole("button", { name: /Home/i })).toBeNull()
    expect(screen.getByRole("button", { name: /Help Center/i })).toBeDefined()
    expect(screen.getByRole("button", { name: /Settings/i })).toBeDefined()
  })

  it("navigates when a nav item is clicked and closes the sidebar", () => {
    const { onClose } = renderSidebar()
    fireEvent.click(screen.getByRole("button", { name: /Settings/i }))
    expect(mocks.navigate).toHaveBeenCalledWith({ to: "/settings" })
    expect(onClose).toHaveBeenCalled()
  })

  it("marks the exact route as active", () => {
    mocks.pathname = "/settings"
    renderSidebar()
    const btn = screen.getByRole("button", { name: /Settings/i })
    expect(btn.className).toContain("bg-neutral-200/60")
    expect(btn.className).toContain("mac-sb-row")
    expect(btn.className).toContain("mac-sb-row-active")
    expect(btn.querySelector(".mac-sb-icon")).not.toBeNull()
  })

  it("marks inactive rows without the native selection class", () => {
    mocks.pathname = "/settings"
    renderSidebar()
    const btn = screen.getByRole("button", { name: /Privacy/i })
    expect(btn.className).not.toContain("mac-sb-row-active")
  })

  it("marks help routes as active via prefix match", () => {
    mocks.pathname = "/help/getting-started"
    renderSidebar()
    const btn = screen.getByRole("button", { name: /Help Center/i })
    expect(btn.className).toContain("bg-neutral-200/60")
  })

  it("shows children when there is no search query", () => {
    renderSidebar(<div data-testid="children-content">blocks list</div>)
    expect(screen.getByTestId("children-content")).toBeDefined()
  })

  it("filters documents and guides by search query", async () => {
    renderSidebar()
    const input = screen.getByRole("textbox", { name: /Search documents and guides/i })
    fireEvent.change(input, { target: { value: "proposal" } })
    await waitFor(() => {
      expect(screen.getByText("Project Proposal")).toBeDefined()
    })
    expect(screen.getByText("Documents")).toBeDefined()
    fireEvent.change(input, { target: { value: "block" } })
    await waitFor(() => {
      expect(screen.getByText("Block Types")).toBeDefined()
    })
    expect(screen.getByText("Guides")).toBeDefined()
    expect(screen.queryByText("Project Proposal")).toBeNull()
  })

  it("shows children when the search has no matches", async () => {
    renderSidebar(<div data-testid="children-content">blocks list</div>)
    const input = screen.getByRole("textbox", { name: /Search documents and guides/i })
    fireEvent.change(input, { target: { value: "zzz-no-match" } })
    await waitFor(() => {
      expect(screen.queryByText("Documents")).toBeNull()
      expect(screen.queryByText("Guides")).toBeNull()
    })
    expect(screen.getByTestId("children-content")).toBeDefined()
  })

  it("navigates to a draft from search results", async () => {
    const { onClose } = renderSidebar()
    const input = screen.getByRole("textbox", { name: /Search documents and guides/i })
    fireEvent.change(input, { target: { value: "meeting" } })
    fireEvent.click(await screen.findByText("Meeting Notes"))
    expect(mocks.navigate).toHaveBeenCalledWith({ to: "/new", search: { draft: "d2" } })
    expect(onClose).toHaveBeenCalled()
  })

  it("navigates to a guide from search results", async () => {
    renderSidebar()
    const input = screen.getByRole("textbox", { name: /Search documents and guides/i })
    fireEvent.change(input, { target: { value: "getting" } })
    fireEvent.click(await screen.findByText("Getting Started"))
    expect(mocks.navigate).toHaveBeenCalledWith({
      to: "/help/$topic",
      params: { topic: "getting-started" },
    })
  })

  it("clears the search query after navigating", async () => {
    renderSidebar()
    const input = screen.getByRole("textbox", { name: /Search documents and guides/i })
    fireEvent.change(input, { target: { value: "meeting" } })
    fireEvent.click(await screen.findByText("Meeting Notes"))
    await waitFor(() => {
      expect(input.getAttribute("value")).toBe("")
    })
  })

  it("shows a sign in button when there is no user", () => {
    mocks.userIsNull = true
    renderSidebar()
    fireEvent.click(screen.getByRole("button", { name: /Sign in/i }))
    expect(screen.getByTestId("signin-dialog").getAttribute("data-open")).toBe("true")
  })

  it("shows the user name and email when signed in", () => {
    renderSidebar()
    expect(screen.getByText("Jane Doe")).toBeDefined()
    expect(screen.getByText("jane@example.com")).toBeDefined()
  })

  it("changes the theme from the user menu", () => {
    renderSidebar()
    fireEvent.click(screen.getByRole("button", { name: /Jane Doe/i }))
    fireEvent.click(screen.getByRole("menuitem", { name: /System/i }))
    expect(mocks.setTheme).toHaveBeenCalledWith("system")
  })

  it("signs out and reloads the page", async () => {
    const reload = vi.fn()
    Object.defineProperty(window, "location", {
      value: { reload },
      writable: true,
    })
    renderSidebar()
    fireEvent.click(screen.getByRole("button", { name: /Jane Doe/i }))
    fireEvent.click(screen.getByRole("menuitem", { name: /Sign out/i }))
    await waitFor(() => {
      expect(mocks.signOut).toHaveBeenCalled()
      expect(reload).toHaveBeenCalled()
    })
  })

  it("shows the upgrade button for free users", () => {
    renderSidebar()
    expect(screen.getByRole("button", { name: /Start Free Trial/i })).toBeDefined()
  })

  it("hides the upgrade button for premium users", () => {
    mocks.user.plan = "premium"
    renderSidebar()
    expect(screen.queryByRole("button", { name: /Start Free Trial/i })).toBeNull()
  })

  it("hides the upgrade button when signed out", () => {
    mocks.userIsNull = true
    renderSidebar()
    expect(screen.queryByRole("button", { name: /Start Free Trial/i })).toBeNull()
  })

  it("starts checkout when the upgrade button is clicked", async () => {
    const { createCheckoutSession } = await import("@/lib/payments")
    const { Analytics } = await import("@/lib/analytics")
    let href = ""
    Object.defineProperty(window, "location", {
      value: { set href(v: string) { href = v } },
      writable: true,
    })
    renderSidebar()
    fireEvent.click(screen.getByRole("button", { name: /Start Free Trial/i }))
    await waitFor(() => {
      expect(createCheckoutSession).toHaveBeenCalledWith("monthly")
      expect(Analytics.upgradeClicked).toHaveBeenCalled()
      expect(href).toBe(mocks.checkoutUrl)
    })
  })
})
