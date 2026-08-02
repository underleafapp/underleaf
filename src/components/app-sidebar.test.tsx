import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react"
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
    isNewUser: false,
  },
  loadDraftMetas: vi.fn().mockResolvedValue([
    { id: "d1", title: "Project Proposal", updatedAt: 100, blockCount: 2 },
    { id: "d2", title: "Meeting Notes", updatedAt: 200, blockCount: 0 },
  ]),
  userIsNull: false,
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

vi.mock("@/components/sign-in-dialog", () => ({
  SignInDialog: ({ open }: { open: boolean }) => <div data-testid="signin-dialog" data-open={open} />,
}))

function renderSidebar(children: ReactNode = <div>content</div>) {
  const onClose = vi.fn()
  render(<AppSidebar onClose={onClose}>{children}</AppSidebar>)
  return { onClose }
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.pathname = "/home"
  mocks.userIsNull = false
  mocks.user.id = "u1"
  mocks.user.name = "Jane Doe"
  mocks.user.email = "jane@example.com"
  mocks.user.avatar_url = null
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
})
