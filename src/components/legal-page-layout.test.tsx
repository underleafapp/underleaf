import { act, fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { useLegalPageNavigation } from "./legal-page-layout"

const items = [
  { title: "First", href: "#first" },
  { title: "Second", href: "#second" },
]

function NavigationHarness() {
  const navigation = useLegalPageNavigation(items, "first")

  return (
    <div ref={navigation.scrollRef} data-testid="scroll-container">
      <output data-testid="active-id">{navigation.activeId}</output>
    </div>
  )
}

describe("useLegalPageNavigation", () => {
  beforeEach(() => {
    document.body.replaceChildren()
  })

  it("keeps the page-specific initial section active", () => {
    render(<NavigationHarness />)

    expect(screen.getByTestId("active-id")).toHaveTextContent("first")
  })

  it("updates the active section from scroll positions", () => {
    const first = document.createElement("h2")
    first.id = "first"
    const second = document.createElement("h2")
    second.id = "second"
    document.body.append(first, second)

    vi.spyOn(first, "getBoundingClientRect").mockReturnValue({ top: 40 } as DOMRect)
    vi.spyOn(second, "getBoundingClientRect").mockReturnValue({ top: 120 } as DOMRect)

    render(<NavigationHarness />)
    fireEvent.scroll(screen.getByTestId("scroll-container"))
    expect(screen.getByTestId("active-id")).toHaveTextContent("second")

    second.getBoundingClientRect = vi.fn(() => ({ top: 180 }) as DOMRect)
    fireEvent.scroll(screen.getByTestId("scroll-container"))
    expect(screen.getByTestId("active-id")).toHaveTextContent("first")
  })

  it("scrolls to and activates a selected section", () => {
    const second = document.createElement("h2")
    second.id = "second"
    second.scrollIntoView = vi.fn()
    document.body.append(second)

    let navigateTo: (item: (typeof items)[number]) => void = () => undefined
    function HarnessWithNavigation() {
      const navigation = useLegalPageNavigation(items, "first")
      navigateTo = navigation.navigateTo
      return <output data-testid="active-id">{navigation.activeId}</output>
    }

    render(<HarnessWithNavigation />)
    act(() => navigateTo(items[1]))

    expect(second.scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "start" })
    expect(screen.getByTestId("active-id")).toHaveTextContent("second")
  })
})
