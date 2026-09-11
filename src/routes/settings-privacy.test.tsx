import { beforeEach, describe, expect, it } from "vitest"
import { fireEvent, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createSettingsTestHarness } from "@/test/settings-test-harness"

const harness = createSettingsTestHarness()

beforeEach(harness.reset)

describe("Privacy section", () => {
  it("toggles analytics opt-out", async () => {
    harness.renderPage()
    fireEvent.click(harness.getSectionNavButtons()[1])
    const switches = screen.getAllByRole("switch")
    await userEvent.click(switches[0])
    expect(harness.defaultSetAnalyticsOptOut).toHaveBeenCalledWith(true)
  })

  it("renders privacy policy link", () => {
    harness.renderPage()
    fireEvent.click(harness.getSectionNavButtons()[1])
    expect(screen.getByText(/Read our privacy policy/)).toBeInTheDocument()
  })
})
