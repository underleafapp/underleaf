import { describe, it, expect, vi } from "vitest"
import { render, screen, within } from "@testing-library/react"
import { LandingHero } from "./landing-hero"
import { LandingNav } from "./landing-nav"
import { LandingFooter } from "./landing-footer"
import { LandingFaq } from "./landing-faq"
import { LandingFeatures } from "./landing-features"
import { LandingTestimonials } from "./landing-testimonials"
import { SectionHeading } from "./section-heading"
import { StartCta } from "./start-cta"
import { InstallDialog, InstallPrompt } from "./install-prompt"
import { AGENT_INSTALL_PROMPT, INSTALL_COMMANDS } from "@/lib/install-commands"
import { HeroScene } from "./hero-scene"
import { BlockLibrary } from "./block-library"
import { TemplatesShowcase } from "./templates-showcase"
import { ImportExport } from "./import-export"
import { LandingSections } from "./landing-sections"
import { DoodleAvatar } from "./doodle-avatar"

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, ...props }: { children?: React.ReactNode; to?: string }) => (
    <a href={props.to}>{children}</a>
  ),
}))

describe("landing components", () => {
  it("LandingHero renders the headline and renders children", () => {
    render(<LandingHero><span data-testid="hero-child">CTA</span></LandingHero>)
    expect(screen.getByText(/let your agent write it/i)).toBeInTheDocument()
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

  it("the page tells its chapters in order and names all three agents", () => {
    render(<LandingSections />)
    const headings = screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)
    const chapters = ["It looks finished from the first line.", "Small, fast, and written in Rust.", "Equations, figures and citations, handled.", "Use the AI you already pay for.", "Or ask from your terminal.", "Free. Private. Yours."]
    expect(headings.filter((text) => chapters.includes(text ?? ""))).toEqual(chapters)
    expect(screen.getByText(/claude, codex or antigravity/i)).toBeInTheDocument()
    expect(screen.queryByText(/in your browser/i)).not.toBeInTheDocument()
    expect(document.body.innerHTML).not.toMatch(/uppercase/)
  })

  it("LandingFaq renders the section heading and questions", () => {
    render(<LandingFaq />)
    expect(screen.getByText("Is Underleaf free?")).toBeInTheDocument()
    expect(screen.getByText(/is my writing private/i)).toBeInTheDocument()
  })


  it("LandingFeatures renders the section heading", () => {
    render(<LandingFeatures />)
    expect(screen.getByText("And it’s still yours to edit.")).toBeInTheDocument()
    expect(screen.getByText("Version history")).toBeInTheDocument()
    expect(screen.getByText("Change the whole look at once")).toBeInTheDocument()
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

  it("StartCta points at the install steps", () => {
    render(<StartCta />)
    expect(screen.getByRole("link", { name: /install underleaf/i })).toHaveAttribute("href", "#install")
    expect(screen.queryByText(/sign in/i)).not.toBeInTheDocument()
  })


  it("HeroScene labels the product demo for assistive tech", () => {
    render(<HeroScene />)
    expect(screen.getByRole("region", { name: /underleaf editor demo/i })).toBeInTheDocument()
  })


  it("BlockLibrary renders the block grid", () => {
    const { container } = render(<BlockLibrary />)
    expect(container.firstChild).toBeInTheDocument()
    expect(screen.getAllByText("Invoices").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Callouts")).toHaveLength(1)
    expect(screen.getByText("Theorems & Proofs")).toBeInTheDocument()
  })

  it("renders the templates", () => {
    render(<TemplatesShowcase />)
    expect(screen.getByText("Start from a template, or the file you have")).toBeInTheDocument()
    expect(screen.getByText("Conference paper")).toBeInTheDocument()
    expect(screen.getByText("Thesis")).toBeInTheDocument()
    expect(screen.getByRole("tab", { name: /thesis/i })).toHaveAttribute("aria-selected")
  })

  it("renders the import and export formats", () => {
    render(<ImportExport />)
    expect(screen.getByText("Bring in")).toBeInTheDocument()
    expect(screen.getByText("Take out")).toBeInTheDocument()
    expect(screen.getByText(/made on your own computer/i)).toBeInTheDocument()
    expect(screen.getByText("Underleaf file")).toBeInTheDocument()
    expect(screen.queryByText("Slides")).not.toBeInTheDocument()
    expect(screen.queryByText("Web page")).not.toBeInTheDocument()
    expect(screen.queryByText("LaTeX")).not.toBeInTheDocument()
  })

  it("DoodleAvatar draws the same face for a name and different faces for different names", () => {
    const draw = (name: string) => render(<DoodleAvatar name={name} />).container.innerHTML.replace(/aria-label="[^"]*"/, "").replace(/_r_\w+_/g, "id")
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
    expect(AGENT_INSTALL_PROMPT).not.toContain("--tools")
    expect(screen.getByRole("button", { name: "Copy the agent prompt" })).toBeTruthy()
  })

  it("links every platform's download to the latest release", () => {
    render(<InstallPrompt />)
    const links = within(screen.getByTestId("app-downloads")).getAllByRole("link")
    expect(links).toHaveLength(5)
    for (const link of links) expect(link.getAttribute("href")).toMatch(/^https:\/\/github\.com\/underleafapp\/underleaf\/releases\/latest\/download\/underleaf-desktop-/)
  })

  it("opens as a dialog while the URL hash is #install and clears it on close", async () => {
    window.history.replaceState(null, "", "/#install")
    render(<InstallDialog />)
    expect(await screen.findByRole("dialog", { name: "Install Underleaf" })).toBeInTheDocument()
    screen.getByRole("button", { name: "Close" }).click()
    await vi.waitFor(() => expect(window.location.hash).toBe(""))
  })
})

