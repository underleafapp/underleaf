import { describe, it, expect, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import { LandingHero } from "./landing-hero"
import { LandingNav } from "./landing-nav"
import { LandingFooter } from "./landing-footer"
import { LandingFaq } from "./landing-faq"
import { SectionHeading } from "./section-heading"
import { StartCta } from "./start-cta"
import { InstallDialog, InstallPrompt } from "./install-prompt"
import { AGENT_INSTALL_PROMPT, INSTALL_COMMANDS } from "@/lib/install-commands"
import { HeroScene } from "./hero-scene"
import { LandingStory } from "./story/story-sections"

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, ...props }: { children?: React.ReactNode; to?: string }) => (
    <a href={props.to}>{children}</a>
  ),
}))

describe("landing components", () => {
  it("LandingHero renders the headline and renders children", () => {
    render(<LandingHero><span data-testid="hero-child">CTA</span></LandingHero>)
    expect(screen.getByText(/worth keeping/i)).toBeInTheDocument()
    expect(screen.getByTestId("hero-child")).toBeInTheDocument()
  })

  it("LandingNav shows the brand and points at the install steps", () => {
    render(<LandingNav />)
    expect(screen.getByText("Underleaf")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Install" })).toHaveAttribute("href", "#install")
    expect(screen.getByRole("link", { name: "GitHub" })).toHaveAttribute("href", "https://github.com/underleafapp/underleaf")
    expect(screen.queryByText(/sign in|pricing/i)).not.toBeInTheDocument()
  })

  it("LandingFooter renders contact and product links", () => {
    render(<LandingFooter />)
    expect(screen.getAllByText(/underleaf/i).length).toBeGreaterThan(0)
    expect(screen.getAllByRole("link").length).toBeGreaterThan(0)
  })

  it("LandingStory tells the tour in order and names all three agents", () => {
    render(<LandingStory />)
    const headings = screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)
    expect(headings).toEqual([
      "What you see is what you print.",
      "Everything you’d draw, drawn.",
      "Bring the AI you already use.",
      "It doesn’t even need the app.",
      "Nothing is ever lost.",
      "Free. Private. Yours.",
    ])
    expect(screen.getByText(/claude, codex and antigravity/i)).toBeInTheDocument()
    expect(screen.queryByText(/in your browser/i)).not.toBeInTheDocument()
  })

  it("LandingFaq renders the section heading and questions", () => {
    render(<LandingFaq />)
    expect(screen.getByText("Is Underleaf free?")).toBeInTheDocument()
    expect(screen.getByText(/is my writing private/i)).toBeInTheDocument()
  })




  it("SectionHeading renders title and description", () => {
    render(<SectionHeading title="My Title" description="My description." />)
    expect(screen.getByText("My Title")).toBeInTheDocument()
    expect(screen.getByText("My description.")).toBeInTheDocument()
  })

  it("StartCta points at the install steps", () => {
    render(<StartCta />)
    expect(screen.getByRole("link", { name: /install underleaf/i })).toHaveAttribute("href", "#install")
    expect(screen.queryByText(/sign in/i)).not.toBeInTheDocument()
  })


  it("HeroScene describes the product picture for assistive tech", () => {
    render(<HeroScene />)
    expect(screen.getByRole("img", { name: /the underleaf app/i })).toBeInTheDocument()
  })





})

describe("InstallPrompt", () => {
  it("offers a copyable agent prompt with the install commands", () => {
    render(<InstallPrompt />)
    expect(screen.getByTestId("agent-install-prompt").textContent).toBe(AGENT_INSTALL_PROMPT)
    expect(AGENT_INSTALL_PROMPT).toContain(INSTALL_COMMANDS[0].command)
    expect(AGENT_INSTALL_PROMPT).toContain(INSTALL_COMMANDS[1].command)
    expect(AGENT_INSTALL_PROMPT).not.toContain("--tools")
    expect(screen.getByRole("button", { name: "Copy the agent prompt" })).toBeTruthy()
  })

  it("opens as a dialog while the URL hash is #install and clears it on close", async () => {
    window.history.replaceState(null, "", "/#install")
    render(<InstallDialog />)
    expect(await screen.findByRole("dialog", { name: "Install Underleaf" })).toBeInTheDocument()
    screen.getByRole("button", { name: "Close" }).click()
    await vi.waitFor(() => expect(window.location.hash).toBe(""))
  })
})

