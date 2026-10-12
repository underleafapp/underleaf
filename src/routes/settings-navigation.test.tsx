import { beforeEach, describe, expect, it } from "vitest"
import { screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createSettingsTestHarness } from "@/test/settings-test-harness"

const harness = createSettingsTestHarness()

beforeEach(harness.reset)

describe("SettingsPage navigation", () => {
  it("renders settings tabs in place of the app sidebar", () => {
    harness.renderPage()
    expect(screen.queryByTestId("app-sidebar")).not.toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Back to documents" })).toHaveAttribute("href", "/home")
    const navButtons = harness.getSectionNavButtons()
    expect(navButtons.length).toBe(5)
    expect(navButtons[0]).toHaveTextContent("Account")
    expect(navButtons[1]).toHaveTextContent("Privacy")
    expect(navButtons[2]).toHaveTextContent("AI & Usage")
    expect(navButtons[3]).toHaveTextContent("Billing")
    expect(navButtons[4]).toHaveTextContent("Agent connections")
  })

  it("switches section when a nav button is clicked", async () => {
    harness.renderPage()
    const navButtons = harness.getSectionNavButtons()
    await userEvent.click(navButtons[2])
    expect(screen.getByText("AI Usage")).toBeInTheDocument()
  })

  it("opens the section selected by a validated settings deep link", () => {
    harness.setRouteSection("ai-usage")
    harness.renderPage()
    expect(screen.getByText("AI Usage")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "AI & Usage" })).toHaveClass("bg-neutral-200/60")
  })

  describe("Mobile layout", () => {
    it("shows section nav on mobile when no drilldown", () => {
      harness.useMobile()
      harness.renderPage()
      expect(screen.getByText("Account")).toBeInTheDocument()
      expect(screen.getByText("Privacy")).toBeInTheDocument()
      expect(screen.getByText("AI & Usage")).toBeInTheDocument()
      expect(screen.getByText("Billing")).toBeInTheDocument()
    })

    it("shows a top-level back button on mobile", () => {
      harness.useMobile()
      harness.renderPage()
      expect(screen.getByRole("link", { name: "Back to documents" })).toHaveAttribute("href", "/home")
    })

    it("drills down to section content when a nav item is clicked on mobile", async () => {
      harness.useMobile()
      harness.renderPage()
      await userEvent.click(screen.getByText("AI & Usage"))
      expect(screen.getByText("AI & Usage")).toBeInTheDocument()
      expect(screen.getByLabelText("Back to settings")).toBeInTheDocument()
    })

    it("goes back from drilldown when back button is clicked", async () => {
      harness.useMobile()
      harness.renderPage()
      await userEvent.click(screen.getByText("Privacy"))
      expect(screen.getByLabelText("Back to settings")).toBeInTheDocument()
      await userEvent.click(screen.getByLabelText("Back to settings"))
      expect(screen.getByText("Account")).toBeInTheDocument()
      expect(screen.getByText("Privacy")).toBeInTheDocument()
      expect(screen.getByText("AI & Usage")).toBeInTheDocument()
      expect(screen.getByText("Billing")).toBeInTheDocument()
    })
  })
})
