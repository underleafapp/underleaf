import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen } from "@testing-library/react"

const mockInvoke = vi.fn()

const mockTermWrite = vi.fn()
const mockTermDispose = vi.fn()
const mockFitAddonFit = vi.fn()
const mockOnData = vi.fn(() => ({ dispose: vi.fn() }))
const mockLoadAddon = vi.fn()
const mockTermOpen = vi.fn()

vi.mock("@/lib/is-tauri", () => ({
  isTauri: vi.fn(),
}))

vi.mock("@/lib/theme-provider", () => ({
  useTheme: () => ({ resolvedTheme: "dark" }),
}))

vi.mock("@/lib/client-logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

vi.mock("@/components/ui/button", () => ({
  Button: ({ children, onClick, ...props }: any) => (
    <button type="button" onClick={onClick} {...props}>{children}</button>
  ),
}))

vi.mock("@phosphor-icons/react", () => ({
  XIcon: ({ className }: any) => <svg className={className} data-testid="x-icon" />,
}))

import { isTauri } from "@/lib/is-tauri"

// Dynamic imports from @tauri-apps/api/core and @tauri-apps/api/event
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => mockInvoke(...args),
}))

vi.mock("@tauri-apps/api/event", () => ({
  listen: (..._args: unknown[]) => Promise.resolve(() => {}),
}))

// xterm mock
let termInstanceId = 0
vi.mock("@xterm/xterm", () => {
  const Terminal = vi.fn().mockImplementation(() => {
    const id = ++termInstanceId
    return {
      loadAddon: mockLoadAddon,
      open: mockTermOpen,
      write: mockTermWrite,
      dispose: mockTermDispose,
      onData: mockOnData,
      cols: 80,
      rows: 24,
      options: { theme: {} },
      element: document.createElement("div"),
      _id: id,
    }
  })
  return { Terminal }
})

vi.mock("@xterm/addon-fit", () => {
  const FitAddon = vi.fn().mockImplementation(() => ({
    fit: mockFitAddonFit,
  }))
  return { FitAddon }
})

import { TerminalPanel } from "./terminal-panel"

beforeEach(() => {
  vi.clearAllMocks()
  termInstanceId = 0
})

describe("TerminalPanel", () => {
  it("returns null when not in Tauri", () => {
    vi.mocked(isTauri).mockReturnValue(false)
    const { container } = render(<TerminalPanel visible={true} />)
    expect(container.innerHTML).toBe("")
  })

  it("renders terminal header in Tauri", () => {
    vi.mocked(isTauri).mockReturnValue(true)
    render(<TerminalPanel visible={true} />)
    expect(screen.getByText("Terminal")).toBeInTheDocument()
  })

  it("shows restart button when not connected", () => {
    vi.mocked(isTauri).mockReturnValue(true)
    render(<TerminalPanel visible={true} />)
    expect(screen.getByText("Restart")).toBeInTheDocument()
  })

  it("calls close callback when close button is clicked", async () => {
    vi.mocked(isTauri).mockReturnValue(true)
    const onClose = vi.fn()
    const user = (await import("@testing-library/user-event")).default.setup()
    render(<TerminalPanel visible={true} onClose={onClose} />)
    const closeBtn = screen.getByTestId("x-icon").closest("button")
    if (closeBtn) await user.click(closeBtn)
    expect(onClose).toHaveBeenCalled()
  })

  it("does not show close button when onClose is not provided", () => {
    vi.mocked(isTauri).mockReturnValue(true)
    render(<TerminalPanel visible={true} />)
    expect(screen.queryByTestId("x-icon")).not.toBeInTheDocument()
  })

  it("has hidden state when visible is false", () => {
    vi.mocked(isTauri).mockReturnValue(true)
    render(<TerminalPanel visible={false} />)
    const container = screen.getByText("Terminal").closest('[class*="flex flex-col"]')
    expect(container?.className).toContain("h-0")
  })

  it("creates xterm terminal when visible becomes true", () => {
    vi.mocked(isTauri).mockReturnValue(true)
    const { rerender } = render(<TerminalPanel visible={false} />)
    rerender(<TerminalPanel visible={true} />)
    expect(mockLoadAddon).toHaveBeenCalled()
  })

  it("handles theme change", () => {
    vi.mocked(isTauri).mockReturnValue(true)
    const { rerender } = render(<TerminalPanel visible={true} />)
    // Rerender to trigger theme effect
    rerender(<TerminalPanel visible={true} />)
  })

  it("does not crash when startTerminal fails", () => {
    vi.mocked(isTauri).mockReturnValue(true)
    mockInvoke.mockRejectedValue(new Error("Tauri not ready"))
    render(<TerminalPanel visible={true} />)
    expect(screen.getByText("Terminal")).toBeInTheDocument()
  })

  it("does not crash when stopTerminal is called", () => {
    vi.mocked(isTauri).mockReturnValue(true)
    const { unmount } = render(<TerminalPanel visible={true} />)
    unmount()
  })
})
