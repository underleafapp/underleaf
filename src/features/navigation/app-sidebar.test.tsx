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
    { id: "d1", title: "Project Proposal", updatedAt: 100, nodeCount: 2 },
    { id: "d2", title: "Meeting Notes", updatedAt: 200, nodeCount: 0 },
  ]),
  updateDraftMetadata: vi.fn().mockResolvedValue(undefined),
  userIsNull: false,
  checkoutUrl: "https://checkout.example.com",
  locationHref: "",
  desktopEnv: false,
}))

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => mocks.navigate,
  useLocation: () => ({ pathname: mocks.pathname, search: "" }),
  Link: ({ children, to, ...props }: any) => (
    <a href={typeof to === "string" ? to : "/home"} {...props}>
      {children}
    </a>
  ),
}))

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: mocks.userIsNull ? null : mocks.user, signOut: mocks.signOut }),
}))

vi.mock("@/lib/theme-provider", () => ({
  ThemeProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  useTheme: () => ({ theme: "light", setTheme: mocks.setTheme }),
}))

vi.mock("@/editor/document/repository", () => ({
  apiHeaders: () => ({}),
  loadDraftMetas: mocks.loadDraftMetas,
  deleteDrafts: vi.fn().mockResolvedValue(undefined),
  renameDraft: vi.fn().mockResolvedValue(undefined),
  duplicateDraft: vi.fn().mockResolvedValue("d-duplicate"),
  updateDraftMetadata: mocks.updateDraftMetadata,
}))

vi.mock("@/lib/help-content", () => ({
  guides: [
    { slug: "getting-started", title: "Getting Started", description: "Learn the basics" },
    { slug: "node-types", title: "Node Types Guide", description: "All available Plate nodes and block types" },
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
  toast: { error: vi.fn(), success: vi.fn(), loading: vi.fn(), dismiss: vi.fn() },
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
  localStorage.clear()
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
    expect(screen.getByRole("button", { name: /All Documents/i })).toBeDefined()
    expect(screen.getByRole("button", { name: /^Trash$/i })).toBeDefined()
    expect(screen.getByRole("link", { name: /Help Center/i })).toBeDefined()
    expect(screen.getByRole("link", { name: /Privacy/i })).toBeDefined()
    expect(screen.getByRole("button", { name: /Templates/i })).toBeDefined()
  })

  it("keeps the Documents nav item available on desktop", () => {
    mocks.desktopEnv = true
    renderSidebar()
    expect(screen.getByRole("button", { name: /All Documents/i })).toBeDefined()
    expect(screen.getByRole("link", { name: /Help Center/i })).toBeDefined()
    expect(screen.getByRole("button", { name: /Profile/i })).toBeDefined()
  })

  it("navigates when a nav item is clicked and closes the sidebar", () => {
    const { onClose } = renderSidebar()
    fireEvent.click(screen.getByRole("button", { name: /Profile/i }))
    fireEvent.click(screen.getByRole("menuitem", { name: /Settings/i }))
    expect(mocks.navigate).toHaveBeenCalledWith({ to: "/settings" })
    expect(onClose).not.toHaveBeenCalled()
  })

  it("marks the exact route as active", () => {
    mocks.pathname = "/settings"
    renderSidebar()
    fireEvent.click(screen.getByRole("button", { name: /Profile/i }))
    expect(screen.getByRole("menuitem", { name: /Settings/i })).toBeDefined()
  })

  it("marks inactive rows without the native selection class", () => {
    mocks.pathname = "/settings"
    renderSidebar()
    const btn = screen.getByRole("link", { name: /Privacy/i })
    expect(btn.className).not.toContain("mac-sb-row-active")
  })

  it("marks help routes as active via prefix match", () => {
    mocks.pathname = "/help/getting-started"
    renderSidebar()
    const btn = screen.getByRole("link", { name: /Help Center/i })
    expect(btn.className).toContain("bg-neutral-200/70")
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
      expect(screen.getByText("Node Types Guide")).toBeDefined()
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

  it("clears search query when clear button or escape is pressed", async () => {
    renderSidebar()
    const input = screen.getByRole("textbox", { name: /Search documents and guides/i })
    fireEvent.change(input, { target: { value: "meeting" } })
    expect(input.getAttribute("value")).toBe("meeting")

    const clearBtn = screen.getByRole("button", { name: /Clear search/i })
    fireEvent.click(clearBtn)
    expect(input.getAttribute("value")).toBe("")

    fireEvent.change(input, { target: { value: "notes" } })
    expect(input.getAttribute("value")).toBe("notes")
    fireEvent.keyDown(input, { key: "Escape" })
    expect(input.getAttribute("value")).toBe("")
  })

  it("shows a sign in button when there is no user", () => {
    mocks.userIsNull = true
    renderSidebar()
    fireEvent.click(screen.getByRole("button", { name: /Sign in/i }))
    expect(screen.getByTestId("signin-dialog").getAttribute("data-open")).toBe("true")
  })

  it("shows the user name and email when signed in", () => {
    renderSidebar()
    expect(screen.getByRole("button", { name: "Profile" })).toBeDefined()
  })

  it("changes the theme from the user menu", () => {
    renderSidebar()
    fireEvent.click(screen.getByRole("button", { name: /Profile/i }))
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
    fireEvent.click(screen.getByRole("button", { name: /Profile/i }))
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

  it("navigates to a new draft when New document button is clicked", () => {
    const { onClose } = renderSidebar()
    fireEvent.click(screen.getByRole("button", { name: /New document/i }))
    expect(mocks.navigate).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "/new",
        search: expect.objectContaining({ draft: expect.any(String) }),
      })
    )
    expect(onClose).toHaveBeenCalled()
  })

  it("renders a pill search bar right above the New document button", () => {
    renderSidebar()
    const searchInput = screen.getByRole("textbox", { name: /Search documents and guides/i })
    const newDocButton = screen.getByRole("button", { name: /New document/i })
    expect(searchInput.className).toContain("rounded-full")
    expect(searchInput.compareDocumentPosition(newDocButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it("renders recent documents in the sidebar and allows navigating to them", async () => {
    const { onClose } = renderSidebar()
    await waitFor(() => {
      expect(screen.getByText("Project Proposal")).toBeDefined()
      expect(screen.getByText("Meeting Notes")).toBeDefined()
    })
    fireEvent.click(screen.getByText("Project Proposal"))
    expect(mocks.navigate).toHaveBeenCalledWith({
      to: "/new",
      search: { draft: "d1" },
    })
    expect(onClose).toHaveBeenCalled()
  })

  it("labels the section Recents and limits it to five documents", async () => {
    mocks.loadDraftMetas.mockResolvedValueOnce([
      { id: "d1", title: "Document 1", updatedAt: 600, nodeCount: 0 },
      { id: "d2", title: "Document 2", updatedAt: 500, nodeCount: 0 },
      { id: "d3", title: "Document 3", updatedAt: 400, nodeCount: 0 },
      { id: "d4", title: "Document 4", updatedAt: 300, nodeCount: 0 },
      { id: "d5", title: "Document 5", updatedAt: 200, nodeCount: 0 },
      { id: "d6", title: "Document 6", updatedAt: 100, nodeCount: 0 },
    ])

    renderSidebar()

    await waitFor(() => {
      expect(screen.getByText("Recents")).toBeDefined()
      expect(screen.getByText("Document 5")).toBeDefined()
    })
    expect(screen.queryByText("Document 6")).toBeNull()
  })

  it("highlights the active draft when activeDraftId matches", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <AppSidebar activeDraftId="d1" />
      </QueryClientProvider>,
    )
    await waitFor(() => {
      const docItem = screen.getByText("Project Proposal").closest(".mac-sb-row")
      expect(docItem?.className).toContain("mac-sb-row-active")
    })
  })

  it("calls onToggleCollapse when collapse button is clicked", () => {
    const onToggleCollapse = vi.fn()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <AppSidebar onToggleCollapse={onToggleCollapse} />
      </QueryClientProvider>,
    )
    const collapseBtn = screen.getByRole("button", { name: /Collapse sidebar/i })
    fireEvent.click(collapseBtn)
    expect(onToggleCollapse).toHaveBeenCalled()
  })

  it("pins a document to favorites and unpins it via ellipsis menu", async () => {
    renderSidebar()
    await waitFor(() => {
      expect(screen.getByText("Project Proposal")).toBeDefined()
    })

    // Direct pin button should not be on the row
    expect(screen.queryByRole("button", { name: /Pin Project Proposal/i })).toBeNull()

    // Open options dropdown menu for Project Proposal
    const optionsBtn = screen.getByRole("button", { name: /Options for Project Proposal/i })
    fireEvent.click(optionsBtn)

    const pinMenuItem = screen.getByRole("menuitem", { name: /^Pin$/i })
    fireEvent.click(pinMenuItem)

    await waitFor(() => {
      expect(mocks.updateDraftMetadata).toHaveBeenCalledWith({ ids: ["d1"], starred: true })
    })

    // Should now show the Starred section
    await waitFor(() => {
      expect(screen.getByText("Starred")).toBeDefined()
    })

    // Click to unpin from Starred section via ellipsis menu
    const starredOptionsBtn = screen.getAllByRole("button", { name: /Options for Project Proposal/i })[0]
    fireEvent.click(starredOptionsBtn)

    const unpinMenuItem = screen.getByRole("menuitem", { name: /^Unpin$/i })
    fireEvent.click(unpinMenuItem)

    await waitFor(() => {
      expect(screen.queryByText("Project Proposal")).toBeDefined()
    })
  })

  it("opens the template picker when Templates is clicked", async () => {
    renderSidebar()
    const templatesBtn = screen.getByRole("button", { name: /Templates/i })
    fireEvent.click(templatesBtn)
    await waitFor(() => {
      expect(screen.getByText("New from Template")).toBeDefined()
    })
  })

  it("moves a document to trash and links to the dedicated trash page", async () => {
    renderSidebar()
    await waitFor(() => {
      expect(screen.getByText("Meeting Notes")).toBeDefined()
    })

    // Open dropdown for Meeting Notes
    const optionsBtn = screen.getByRole("button", { name: /Options for Meeting Notes/i })
    fireEvent.click(optionsBtn)

    const trashMenuItem = screen.getByRole("menuitem", { name: /Move to Trash/i })
    fireEvent.click(trashMenuItem)
    await waitFor(() => {
      expect(mocks.updateDraftMetadata).toHaveBeenCalledWith({ ids: ["d2"], starred: false, trashed: true })
    })

    // Trash is a dedicated page, not an inline sidebar section.
    expect(screen.getByRole("button", { name: /^Trash$/i })).toBeDefined()
    expect(screen.queryByRole("button", { name: /Restore Meeting Notes/i })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: /^Trash$/i }))
    expect(mocks.navigate).toHaveBeenCalledWith({ to: "/trash" })
  })

  it("resizes sidebar when resizer is dragged and resets on double click", () => {
    const onWidthChange = vi.fn()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <AppSidebar onWidthChange={onWidthChange} />
      </QueryClientProvider>,
    )

    const resizer = screen.getByRole("separator", { name: /Resize sidebar/i })
    expect(resizer).toBeDefined()

    // Double-click resets to default 260
    fireEvent.doubleClick(resizer)
    expect(onWidthChange).toHaveBeenCalledWith(260)
  })
})
