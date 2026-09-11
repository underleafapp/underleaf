import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { CardGroup, SettingRow, Switch } from "./settings-primitives"

describe("settings primitives", () => {
  it("composes a titled card and labeled setting row", () => {
    render(
      <CardGroup title="Preferences">
        <SettingRow label="Theme" description="Choose an appearance" control={<button type="button">System</button>} />
      </CardGroup>,
    )

    expect(screen.getByText("Preferences")).toBeInTheDocument()
    expect(screen.getByText("Theme")).toBeInTheDocument()
    expect(screen.getByText("Choose an appearance")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "System" })).toBeInTheDocument()
  })

  it("exposes switch state and forwards toggles", () => {
    const onChange = vi.fn()
    const { rerender } = render(<Switch id="analytics" checked={false} onChange={onChange} />)

    const switchControl = screen.getByRole("switch")
    expect(switchControl).toHaveAttribute("id", "analytics")
    expect(switchControl).toHaveAttribute("aria-checked", "false")
    fireEvent.click(switchControl)
    expect(onChange).toHaveBeenCalledTimes(1)

    rerender(<Switch id="analytics" checked onChange={onChange} />)
    expect(screen.getByRole("switch")).toHaveAttribute("aria-checked", "true")
  })
})
