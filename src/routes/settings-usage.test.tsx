import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, screen } from "@testing-library/react"
import { createSettingsTestHarness } from "@/test/settings-test-harness"

const harness = createSettingsTestHarness()

beforeEach(harness.reset)

describe("AI & Usage section", () => {
  it("renders with usage data showing chart", () => {
    harness.renderPage()
    fireEvent.click(harness.getSectionNavButtons()[2])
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
    vi.mocked(harness.useUsageHistory).mockReturnValue({ data: undefined, isLoading: true, isError: false } as any)
    harness.renderPage()
    fireEvent.click(harness.getSectionNavButtons()[2])
    expect(screen.getByTestId("icon-spinner")).toBeInTheDocument()
  })

  it("shows error state when isError is true", () => {
    vi.mocked(harness.useUsageHistory).mockReturnValue({ data: undefined, isLoading: false, isError: true } as any)
    harness.renderPage()
    fireEvent.click(harness.getSectionNavButtons()[2])
    expect(screen.getByText("Failed to load usage data.")).toBeInTheDocument()
  })

  it("shows empty state when history is empty", () => {
    vi.mocked(harness.useUsageHistory).mockReturnValue({
      data: { history: [], today: { totalUsed: 0, totalLimit: 100, totalRemaining: 100, freeUsed: 0, freeLimit: 50, freeRemaining: 50, userUsed: 0, userLimit: 50, userRemaining: 50 } },
      isLoading: false,
      isError: false,
    } as any)
    harness.renderPage()
    fireEvent.click(harness.getSectionNavButtons()[2])
    expect(screen.getByText("No usage data yet.")).toBeInTheDocument()
  })

  it("shows empty state when history has only platform-wide rows", () => {
    vi.mocked(harness.useUsageHistory).mockReturnValue({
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
    harness.renderPage()
    fireEvent.click(harness.getSectionNavButtons()[2])
    expect(screen.getByText("No usage data yet.")).toBeInTheDocument()
    expect(screen.queryByTestId("bar-chart")).not.toBeInTheDocument()
  })
})

describe("dayLabel", () => {
  it("formats ISO week labels as W<week>", () => {
    expect(harness.dayLabel("2024-W23")).toBe("W23")
  })

  it("formats calendar dates as a short weekday in UTC", () => {
    expect(harness.dayLabel("2024-01-01")).toBe("Mon")
  })

  it("returns the raw value for unparseable dates", () => {
    expect(harness.dayLabel("garbage")).toBe("garbage")
    expect(harness.dayLabel("not-a-date")).toBe("not-a-date")
  })
})
