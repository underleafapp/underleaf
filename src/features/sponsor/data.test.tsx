import { describe, it, expect } from "vitest"
import { render, screen } from "@testing-library/react"
import { SPONSORS } from "@/features/sponsor/data"

describe("SPONSORS", () => {
  it("lists a non-empty set of sponsors", () => {
    expect(SPONSORS.length).toBeGreaterThan(0)
  })

  it("gives every sponsor a name and a renderable logo component", () => {
    for (const sponsor of SPONSORS) {
      expect(typeof sponsor.name).toBe("string")
      expect(sponsor.name.length).toBeGreaterThan(0)
      expect(typeof sponsor.logo).toBe("function")
    }
  })

  it("renders every sponsor logo", () => {
    for (const sponsor of SPONSORS) {
      const Logo = sponsor.logo
      const { container, unmount } = render(<Logo />)
      expect(container.firstChild).toBeInTheDocument()
      if (sponsor.name !== "LaTeX") {
        expect(screen.getAllByText(sponsor.name).length).toBeGreaterThan(0)
      } else {
        expect(screen.getAllByText("L").length).toBeGreaterThan(0)
      }
      unmount()
    }
  })
})