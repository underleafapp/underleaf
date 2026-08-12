import { describe, it, expect } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import AccordionFeatureSection from "./accordion-feature-section"

describe("AccordionFeatureSection", () => {
  it("renders the section heading and default feature titles", () => {
    render(<AccordionFeatureSection />)
    expect(screen.getByText(/built for performance/i)).toBeInTheDocument()
    expect(screen.getByText("Instant In-Browser Compiler")).toBeInTheDocument()
    expect(screen.getByText("Private & Auto-Saved")).toBeInTheDocument()
    expect(screen.getByText("Source View Mode")).toBeInTheDocument()
  })

  it("renders the first feature's description by default", () => {
    render(<AccordionFeatureSection />)
    expect(screen.getByText(/renders documents directly inside your browser/i)).toBeInTheDocument()
  })

  it("accepts a custom feature list", () => {
    render(
      <AccordionFeatureSection
        features={[{ id: 1, title: "Custom Feature", description: "Custom description." }]}
      />,
    )
    expect(screen.getByText("Custom Feature")).toBeInTheDocument()
    expect(screen.getByText("Custom description.")).toBeInTheDocument()
  })

  it("expands a feature when its trigger is clicked", async () => {
    const user = userEvent.setup()
    render(<AccordionFeatureSection />)
    await user.click(screen.getByRole("button", { name: /source view mode/i }))
    expect(screen.getByText(/toggle source view at any point/i)).toBeInTheDocument()
  })
})