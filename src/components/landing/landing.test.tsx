import { describe, it, expect, vi } from "vitest"
import { fireEvent, render, screen, within } from "@testing-library/react"
import { LandingHero } from "./landing-hero"
import { LandingNav } from "./landing-nav"
import { LandingFooter } from "./landing-footer"
import { StartCta } from "./start-cta"
import { InstallPrompt } from "./install-prompt"
import { InstallDialog } from "./install-dialog"
import { AGENT_CLI_INSTALL_PROMPT, CLI_INSTALL_COMMANDS } from "@/lib/install-cli-commands"
import { AGENT_INSTALL_PROMPT, INSTALL_COMMANDS } from "@/lib/install-commands"
import { HeroScene } from "./hero-scene"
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
    expect(screen.getByRole("heading", { level: 1, name: /the document tool for every agent/i })).toBeInTheDocument()
    expect(screen.getByTestId("hero-child")).toBeInTheDocument()
  })

  it("LandingNav shows the brand and points at the install steps", () => {
    render(<LandingNav />)
    expect(screen.getByText("Underleaf")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Features" })).toHaveAttribute("href", "#features")
    expect(screen.getByRole("link", { name: "Blocks" })).toHaveAttribute("href", "#blocks")
    expect(screen.getByRole("link", { name: "Questions" })).toHaveAttribute("href", "#questions")
    expect(screen.queryByRole("link", { name: "App" })).not.toBeInTheDocument()
    expect(screen.queryByRole("link", { name: "Templates" })).not.toBeInTheDocument()
    expect(screen.queryByRole("link", { name: "Open source" })).not.toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Install" })).toHaveAttribute("href", "#install")
    expect(screen.getByRole("link", { name: "GitHub" })).toHaveAttribute("href", "https://github.com/underleafapp/underleaf")
    expect(screen.queryByText(/sign in|pricing/i)).not.toBeInTheDocument()
  })

  it("LandingNav tucks in like an island once the page scrolls", async () => {
    const { container } = render(<LandingNav />)
    const pill = container.querySelector("nav > div")!
    expect(pill).not.toHaveAttribute("data-compact")
    Object.defineProperty(window, "scrollY", { value: 400, configurable: true })
    window.dispatchEvent(new Event("scroll"))
    await vi.waitFor(() => expect(pill).toHaveAttribute("data-compact"))
    Object.defineProperty(window, "scrollY", { value: 48, configurable: true })
    window.dispatchEvent(new Event("scroll"))
    await new Promise((resolve) => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve)))
    expect(pill).toHaveAttribute("data-compact")
    Object.defineProperty(window, "scrollY", { value: 0, configurable: true })
    window.dispatchEvent(new Event("scroll"))
    await vi.waitFor(() => expect(pill).not.toHaveAttribute("data-compact"))
  })

  it("LandingFooter renders contact and product links", () => {
    render(<LandingFooter />)
    expect(screen.getAllByText(/underleaf/i).length).toBeGreaterThan(0)
    expect(screen.getAllByRole("link").length).toBeGreaterThan(0)
  })

  it("the page runs its sections in order and makes no claims that stopped being true", () => {
    render(<LandingSections />)
    const headings = screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)
    expect(headings).toEqual([
      "Your agent brings the equations, figures, citations and charts. Underleaf sets the page.",
      "Edit it yourself, down to the page.",
      "Share it, read it, take it with you.",
      "Blocks for reports, briefs, and papers.",
      "What students say.",
      "Questions.",
      "Free. Local. Yours.",
    ])
    expect(screen.getByText("Bring your own AI")).toBeInTheDocument()
    for (const agent of ["Claude", "Codex", "Antigravity", "OpenCode"]) expect(screen.getByText(agent)).toBeInTheDocument()
    const text = document.body.textContent ?? ""
    for (const stale of [/written in rust/i, /50 MB/, /4 ms/, /typst/i, /tauri/i, /DOCX/]) expect(text).not.toMatch(stale)
    expect(text).not.toMatch(/theorems?|lemma|problem block|exercise block|résumés?|resume pages?|invoices?|memo headers?|key figures/i)
    expect(text).toMatch(/terminal/i)
    expect(document.body.innerHTML).not.toMatch(/uppercase/)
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

  it("DoodleAvatar draws the same face for a name and different faces for different names", () => {
    const draw = (name: string) => render(<DoodleAvatar name={name} />).container.innerHTML.replace(/aria-label="[^"]*"/, "").replace(/_r_\w+_/g, "id")
    expect(draw("Maya")).toBe(draw("Maya"))
    const faces = new Set(["Maya", "Claude", "Iris", "Tomas", "Noor", "Kenji"].map(draw))
    expect(faces.size).toBeGreaterThan(3)
    expect(screen.getAllByRole("img", { name: "Maya avatar" }).length).toBeGreaterThan(0)
  })
})

describe("InstallPrompt", () => {
  it("offers a copyable agent prompt with the install commands", async () => {
    render(<InstallPrompt />)
    fireEvent.click(screen.getByRole("button", { name: "Copy the agent prompt" }))
    await vi.waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenLastCalledWith(AGENT_INSTALL_PROMPT))
    expect(AGENT_INSTALL_PROMPT).toContain(INSTALL_COMMANDS[0].command)
    expect(AGENT_INSTALL_PROMPT).toContain(INSTALL_COMMANDS[1].command)
    expect(AGENT_INSTALL_PROMPT).not.toContain("--tools")
  })

  it("links every platform's download to the latest release", () => {
    render(<InstallPrompt />)
    const links = within(screen.getByTestId("app-downloads")).getAllByRole("link")
    expect(links).toHaveLength(5)
    for (const link of links) expect(link.getAttribute("href")).toMatch(/^https:\/\/github\.com\/underleafapp\/underleaf\/releases\/latest\/download\/underleaf-desktop-/)
  })

  it("gives Mac downloads the command that clears the quarantine flag", () => {
    render(<InstallPrompt />)
    expect(screen.getByTestId("mac-quarantine-command").textContent).toBe("xattr -dr com.apple.quarantine /Applications/Underleaf.app")
    expect(screen.getByRole("button", { name: "Copy the Mac command" })).toBeTruthy()
  })

  it("opens as a dialog while the URL hash is #install and clears it on close", async () => {
    window.history.replaceState(null, "", "/#install")
    render(<InstallDialog />)
    expect(await screen.findByRole("dialog", { name: "Install Underleaf" })).toBeInTheDocument()
    screen.getByRole("button", { name: "Close" }).click()
    await vi.waitFor(() => expect(window.location.hash).toBe(""))
  })

  it("offers just the command line, for people who use Underleaf from their own agent", async () => {
    window.history.replaceState(null, "", "/#install")
    render(<InstallDialog />)
    await screen.findByRole("dialog", { name: "Install Underleaf" })
    const app = screen.getByRole("radio", { name: "Desktop app" })
    expect(app).toHaveAttribute("aria-checked", "true")
    fireEvent.click(screen.getByRole("radio", { name: "Command line only" }))
    expect(app).toHaveAttribute("aria-checked", "false")
    fireEvent.click(screen.getByRole("radio", { name: "macOS / Linux" }))
    expect(screen.getByText(CLI_INSTALL_COMMANDS[0].command)).toBeInTheDocument()
    // Both choices stay laid out in one cell, so the dialog keeps its size; only the chosen one is shown and reachable.
    expect(screen.getByTestId("app-downloads").closest("[aria-hidden]")).toHaveAttribute("aria-hidden", "true")
    fireEvent.click(screen.getByRole("button", { name: "Copy the agent prompt" }))
    await vi.waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenLastCalledWith(AGENT_CLI_INSTALL_PROMPT))
    expect(AGENT_CLI_INSTALL_PROMPT).toContain("mcp serve --root")
  })
})
