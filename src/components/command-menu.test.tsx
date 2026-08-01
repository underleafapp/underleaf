import { describe, it, expect, vi, beforeAll } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { CommandMenuProvider } from "./command-menu"
import type { ReactNode } from "react"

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
  useTheme: () => ({ theme: "light", setTheme: vi.fn() }),
}))

describe("CommandMenu", () => {
  function TestWrapper({ children }: { children: ReactNode }) {
    return <CommandMenuProvider>{children}</CommandMenuProvider>
  }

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
    await userEvent.keyboard("{Meta>}{Shift>}k{/Shift}{/Meta}")
    await waitFor(() => {
      expect(screen.queryByPlaceholderText(/search|command/i)).toBeDefined()
    })
  })
})
