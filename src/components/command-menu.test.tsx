import { describe, it, expect, vi, beforeAll, afterEach } from "vitest"
import { render, screen, waitFor, fireEvent, cleanup } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { CommandMenuProvider, useRegisterCommands } from "./command-menu"
import type { ReactNode } from "react"

const { mockTheme, mockDesktop } = vi.hoisted(() => ({
  mockTheme: { current: "light", resolved: "light", setTheme: vi.fn() },
  mockDesktop: { isDesktop: false },
}))

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn()
})

vi.mock("@/lib/draft-storage", () => ({
  loadDraftMetas: vi.fn().mockResolvedValue([
    { id: "d1", title: "Draft One", updatedAt: 100, blockCount: 2 },
    { id: "d2", title: "Draft Two", updatedAt: 200, blockCount: 0 },
  ]),
  getMaxDrafts: vi.fn().mockReturnValue(5),
}))

vi.mock("@/lib/theme-provider", () => ({
  ThemeProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  ThemeProviderContext: { Provider: ({ children }: { children: ReactNode }) => <>{children}</> },
  useTheme: () => ({ theme: mockTheme.current, setTheme: mockTheme.setTheme, resolvedTheme: mockTheme.resolved }),
}))

vi.mock("@/lib/desktop-env", () => ({
  isDesktop: () => mockDesktop.isDesktop,
}))

describe("CommandMenu", () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  function TestWrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <CommandMenuProvider>{children}</CommandMenuProvider>
      </QueryClientProvider>
    )
  }

  type FixtureCommand = { id: string; label: string; description?: string; keywords?: string[]; shortcut?: string; onSelect: () => void }

  function RegisteringFixture({ commands }: { commands: FixtureCommand[] }) {
    useRegisterCommands("Custom", commands)
    return null
  }

  async function openMenu() {
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "K", metaKey: true, shiftKey: true, bubbles: true }),
    )
    const input = await screen.findByPlaceholderText(/search/i)
    fireEvent.click(input)
    return input
  }

  afterEach(() => {
    queryClient.clear()
    localStorage.removeItem("underleaf-command-menu-recent:v1")
    mockDesktop.isDesktop = false
    cleanup()
  })

  it("renders without crashing", () => {
    render(
      <TestWrapper>
        <div data-testid="content">Content</div>
      </TestWrapper>,
    )
    expect(screen.getByTestId("content")).toBeDefined()
  })

  it("opens command menu on Shift+Cmd+K", async () => {
    render(
      <TestWrapper>
        <div>Content</div>
      </TestWrapper>,
    )
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "K", metaKey: true, shiftKey: true, bubbles: true }),
    )
    await waitFor(() => {
      expect(screen.queryByPlaceholderText(/search|command/i)).toBeDefined()
    })
  })

  it("hides the Dashboard command on desktop", async () => {
    mockDesktop.isDesktop = true
    render(
      <TestWrapper>
        <div>Content</div>
      </TestWrapper>,
    )
    await openMenu()
    expect(screen.queryByText("Dashboard")).toBeNull()
    expect(screen.getByText("New Draft")).toBeDefined()
    expect(screen.getByText("Help")).toBeDefined()
  })

  it("shows registered commands from extra groups", async () => {
    render(
      <TestWrapper>
        <RegisteringFixture commands={[{ id: "c1", label: "Archive Draft", onSelect: () => {} }]} />
      </TestWrapper>,
    )
    await openMenu()
    expect(screen.getByText("Archive Draft")).toBeDefined()
    expect(screen.getByText("Custom")).toBeDefined()
  })

  it("filters registered commands by search input", async () => {
    render(
      <TestWrapper>
        <RegisteringFixture
          commands={[
            { id: "c1", label: "Archive Draft", onSelect: () => {} },
            { id: "c2", label: "Duplicate Draft", onSelect: () => {} },
          ]}
        />
      </TestWrapper>,
    )
    await openMenu()
    await userEvent.keyboard("Archive")
    expect(screen.getByText("Archive Draft")).toBeDefined()
    expect(screen.queryByText("Duplicate Draft")).toBeNull()
  })

  it("executing a command calls its action and closes the palette", async () => {
    const action = vi.fn()
    render(
      <TestWrapper>
        <RegisteringFixture commands={[{ id: "c1", label: "Delete Block", onSelect: action }]} />
      </TestWrapper>,
    )
    await openMenu()
    fireEvent.click(screen.getByText("Delete Block"))
    expect(action).toHaveBeenCalledTimes(1)
    await waitFor(() => {
      expect(screen.queryByPlaceholderText(/search/i)).toBeNull()
    })
  })

  it("shows empty state when no commands match the search", async () => {
    render(
      <TestWrapper>
        <RegisteringFixture commands={[{ id: "c1", label: "Archive Draft", onSelect: () => {} }]} />
      </TestWrapper>,
    )
    await openMenu()
    await userEvent.keyboard("zzzz")
    expect(screen.getByText("No results found.")).toBeDefined()
    expect(screen.queryByText("Archive Draft")).toBeNull()
  })

  it("closes the palette on Escape", async () => {
    render(
      <TestWrapper>
        <div>Content</div>
      </TestWrapper>,
    )
    await openMenu()
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    await waitFor(() => {
      expect(screen.queryByPlaceholderText(/search/i)).toBeNull()
    })
  })

  it("closes the palette when the keyboard shortcut is toggled again", async () => {
    render(
      <TestWrapper>
        <div>Content</div>
      </TestWrapper>,
    )
    await openMenu()
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "K", metaKey: true, shiftKey: true, bubbles: true }),
    )
    await waitFor(() => {
      expect(screen.queryByPlaceholderText(/search/i)).toBeNull()
    })
  })

  it("removes registered commands when they are unregistered", async () => {
    const { rerender } = render(
      <TestWrapper>
        <RegisteringFixture commands={[{ id: "c1", label: "Temporary Command", onSelect: () => {} }]} />
      </TestWrapper>,
    )
    await openMenu()
    expect(screen.getByText("Temporary Command")).toBeDefined()

    rerender(
      <TestWrapper>
        <RegisteringFixture commands={[]} />
      </TestWrapper>,
    )
    await waitFor(() => {
      expect(screen.queryByText("Temporary Command")).toBeNull()
    })
  })

  it("renders shortcut hints on registered commands", async () => {
    const commands: Array<{ id: string; label: string; shortcut: string; onSelect: () => void }> = [
      { id: "c1", label: "Export PDF", shortcut: "⇧⌘E", onSelect: () => {} },
    ]
    render(
      <TestWrapper>
        <RegisteringFixture commands={commands} />
      </TestWrapper>,
    )
    await openMenu()
    expect(screen.getByText("Export PDF")).toBeDefined()
    expect(screen.getByText("⇧⌘E")).toBeDefined()
  })

  it("renders command descriptions in the action hub", async () => {
    render(
      <TestWrapper>
        <RegisteringFixture commands={[{ id: "c1", label: "Export PDF", description: "Build and download a PDF", onSelect: () => {} }]} />
      </TestWrapper>,
    )
    await openMenu()
    expect(screen.getByText("Build and download a PDF")).toBeDefined()
  })

  it("promotes selected commands to Suggested and removes their duplicate", async () => {
    const action = vi.fn()
    render(
      <TestWrapper>
        <RegisteringFixture commands={[{ id: "c1", label: "Archive Draft", onSelect: action }]} />
      </TestWrapper>,
    )
    await openMenu()
    fireEvent.click(screen.getByText("Archive Draft"))
    expect(action).toHaveBeenCalledTimes(1)

    await openMenu()
    expect(screen.getByText("Suggested")).toBeDefined()
    expect(screen.getAllByText("Archive Draft")).toHaveLength(1)
  })

  it("deduplicates recent commands and keeps the history capped at eight", async () => {
    localStorage.setItem(
      "underleaf-command-menu-recent:v1",
      JSON.stringify(["c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8", "c9"]),
    )
    render(
      <TestWrapper>
        <RegisteringFixture
          commands={Array.from({ length: 9 }, (_, index) => ({
            id: `c${index + 1}`,
            label: `Command ${index + 1}`,
            onSelect: () => {},
          }))}
        />
      </TestWrapper>,
    )
    await openMenu()
    fireEvent.click(screen.getByText("Command 1"))
    expect(JSON.parse(localStorage.getItem("underleaf-command-menu-recent:v1")!)).toEqual([
      "c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8",
    ])
  })

  it("shows recent documents from draft storage", async () => {
    render(
      <TestWrapper>
        <div>Content</div>
      </TestWrapper>,
    )
    await openMenu()
    await waitFor(() => {
      expect(screen.getByText("Draft One")).toBeDefined()
    })
    expect(screen.getByText("Draft Two")).toBeDefined()
    expect(screen.getByText("Recent Documents")).toBeDefined()
  })

  it("cycles the theme when the theme item is selected", async () => {
    mockTheme.current = "light"
    render(
      <TestWrapper>
        <div>Content</div>
      </TestWrapper>,
    )
    await openMenu()
    expect(screen.getByText("Theme: Light")).toBeDefined()
    fireEvent.click(screen.getByText("Theme: Light"))
    expect(mockTheme.setTheme).toHaveBeenCalledWith("dark")
    await waitFor(() => {
      expect(screen.queryByPlaceholderText(/search/i)).toBeNull()
    })
  })

  it("shows system theme label using resolved theme", async () => {
    mockTheme.current = "system"
    mockTheme.resolved = "dark"
    render(
      <TestWrapper>
        <div>Content</div>
      </TestWrapper>,
    )
    await openMenu()
    expect(screen.getByText("Theme: System (Dark)")).toBeDefined()
  })
})
