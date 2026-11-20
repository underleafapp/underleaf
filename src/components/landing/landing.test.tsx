import { describe, it, expect, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import { LandingHero } from "./landing-hero"
import { LandingNav } from "./landing-nav"
import { LandingFooter } from "./landing-footer"
import { LandingFaq } from "./landing-faq"
import { LandingFeatures } from "./landing-features"
import { LandingTestimonials } from "./landing-testimonials"
import { SectionHeading } from "./section-heading"
import { StartCta } from "./start-cta"
import { AGENT_INSTALL_PROMPT, INSTALL_COMMANDS, InstallPrompt } from "./install-prompt"
import { HeroScene } from "./hero-scene"
import { AiAgent } from "./ai-agent"
import { BlockLibrary } from "./block-library"
import { TemplatesShowcase } from "./templates-showcase"
import { ImportExport } from "./import-export"
import { DoodleAvatar } from "./doodle-avatar"

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, ...props }: { children?: React.ReactNode; to?: string }) => (
    <a href={props.to}>{children}</a>
  ),
}))

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: null }),
}))

describe("landing components", () => {
  it("LandingHero renders the headline and renders children", () => {
    render(<LandingHero><span data-testid="hero-child">CTA</span></LandingHero>)
    expect(screen.getByText(/write better documents/i)).toBeInTheDocument()
    expect(screen.getByTestId("hero-child")).toBeInTheDocument()
  })

  it("LandingNav shows the brand and calls onSignIn", async () => {
    const onSignIn = vi.fn()
    const userEvent = (await import("@testing-library/user-event")).default
    const user = userEvent.setup()
    render(<LandingNav onSignIn={onSignIn} />)
    expect(screen.getByText("Underleaf")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /sign in/i }))
    expect(onSignIn).toHaveBeenCalledTimes(1)
  })

  it("LandingFooter renders contact and product links", () => {
    render(<LandingFooter />)
    expect(screen.getAllByText(/underleaf/i).length).toBeGreaterThan(0)
    expect(screen.getAllByRole("link").length).toBeGreaterThan(0)
  })

  it("LandingFaq renders the section heading and questions", () => {
    render(<LandingFaq />)
    expect(screen.getByText("What is Underleaf?")).toBeInTheDocument()
    expect(screen.getByText(/is my writing private/i)).toBeInTheDocument()
  })


  it("LandingFeatures renders the section heading", () => {
    render(<LandingFeatures />)
    expect(screen.getByText("Write together, roll back anything")).toBeInTheDocument()
  })

  it("LandingTestimonials renders testimonials", () => {
    render(<LandingTestimonials />)
    expect(screen.getAllByRole("blockquote").length).toBeGreaterThan(0)
    expect(screen.getAllByText(/write in blocks: text, code, math/i).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/getting 10\/10 in lab assignments/i).length).toBeGreaterThan(0)
    expect(screen.getAllByText("Pranav").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Tanmay Aaglave").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Dhruv Jain").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Piyush Aggarwal").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Student").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Shared by early.tools").length).toBeGreaterThan(0)
    expect(screen.queryAllByText(/^my friend$|^my roommate$/i)).toHaveLength(0)
  })

  it("SectionHeading renders title and description", () => {
    render(<SectionHeading title="My Title" description="My description." />)
    expect(screen.getByText("My Title")).toBeInTheDocument()
    expect(screen.getByText("My description.")).toBeInTheDocument()
  })

  it("StartCta calls onSignIn when the sign-in button is clicked", async () => {
    const onSignIn = vi.fn()
    const userEvent = (await import("@testing-library/user-event")).default
    const user = userEvent.setup()
    render(<StartCta onSignIn={onSignIn} />)
    await user.click(screen.getByRole("button", { name: /sign in/i }))
    expect(onSignIn).toHaveBeenCalledTimes(1)
  })

  it("StartCta hides the sign-in button when showSignIn is false", () => {
    render(<StartCta onSignIn={vi.fn()} showSignIn={false} />)
    expect(screen.queryByRole("button", { name: /sign in/i })).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: /start writing/i })).toBeInTheDocument()
  })


  it("HeroScene labels the product demo for assistive tech", () => {
    render(<HeroScene />)
    expect(screen.getByRole("img", { name: /agent writes a results section/i })).toBeInTheDocument()
  })

  it("AiAgent shows the agent catching its own mistake", () => {
    render(<AiAgent />)
    expect(screen.getByText("Mistakes caught before you see them")).toBeInTheDocument()
    expect(screen.getByText("Everything checks out")).toBeInTheDocument()
  })

  it("BlockLibrary renders the block grid", () => {
    const { container } = render(<BlockLibrary />)
    expect(container.firstChild).toBeInTheDocument()
    expect(screen.getByText("Everything a paper needs")).toBeInTheDocument()
    expect(screen.getAllByText("Callouts")).toHaveLength(1)
    expect(screen.getByText("Theorems & Proofs")).toBeInTheDocument()
  })

  it("renders the templates", () => {
    render(<TemplatesShowcase />)
    expect(screen.getByText("Start from a template, or the file you have")).toBeInTheDocument()
    expect(screen.getByText("Conference paper")).toBeInTheDocument()
    expect(screen.getByText("Thesis")).toBeInTheDocument()
  })

  it("renders the import and export formats", () => {
    render(<ImportExport />)
    expect(screen.getByText("Bring in")).toBeInTheDocument()
    expect(screen.getByText("Take out")).toBeInTheDocument()
    expect(screen.getByText(/made on your own device/i)).toBeInTheDocument()
  })

  it("DoodleAvatar draws the same face for a name and different faces for different names", () => {
    const draw = (name: string) => render(<DoodleAvatar name={name} />).container.innerHTML.replace(/aria-label="[^"]*"/, "")
    expect(draw("Maya")).toBe(draw("Maya"))
    const faces = new Set(["Maya", "Claude", "Iris", "Tomas", "Noor", "Kenji"].map(draw))
    expect(faces.size).toBeGreaterThan(3)
    expect(screen.getAllByRole("img", { name: "Maya avatar" }).length).toBeGreaterThan(0)
  })
})

describe("InstallPrompt", () => {
  it("offers a copyable agent prompt with the install commands", () => {
    render(<InstallPrompt />)
    expect(screen.getByTestId("agent-install-prompt").textContent).toBe(AGENT_INSTALL_PROMPT)
    expect(AGENT_INSTALL_PROMPT).toContain(INSTALL_COMMANDS[0].command)
    expect(AGENT_INSTALL_PROMPT).toContain(INSTALL_COMMANDS[1].command)
    expect(AGENT_INSTALL_PROMPT).toContain("underleaf setup --tools core")
    expect(screen.getByRole("button", { name: "Copy the agent prompt" })).toBeTruthy()
  })
})

