import { describe, it, expect, vi, afterEach } from "vitest"
import { render, screen } from "@testing-library/react"

vi.mock("@/components/landing/landing-nav", () => ({ LandingNav: () => null }))
vi.mock("@/components/landing/landing-hero", () => ({ LandingHero: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }))
vi.mock("@/components/landing/hero-scene", () => ({ HeroScene: () => null }))
vi.mock("@/components/landing/use-light-landing", () => ({ useLightLanding: () => undefined }))
vi.mock("@/components/landing/start-cta", () => ({ StartCta: () => <a href="#install">Install Underleaf</a> }))
vi.mock("@/components/landing/install-dialog", () => ({ InstallDialog: () => null }))
vi.mock("@/components/landing/landing-footer", () => ({ LandingFooter: () => null }))
vi.mock("@/components/landing/landing-sections", () => ({ LandingSections: () => null }))
vi.mock("@/features/local/local-home", () => ({ LocalHome: () => <h1>Your documents</h1> }))
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => <a href={to}>{children}</a>,
}))

const { Route } = await import("./index")
const Page = (Route as unknown as { options: { component: () => React.ReactNode } }).options.component

describe("/", () => {
  afterEach(() => { delete window.__UNDERLEAF_LOCAL__ })

  it("shows the landing page on the website", () => {
    render(<Page />)
    expect(screen.getByRole("link", { name: "Install Underleaf" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /try it in your browser/i })).toHaveAttribute("href", "/write")
  })

  it("shows the document list in the app", () => {
    window.__UNDERLEAF_LOCAL__ = { apiVersion: 1 }
    render(<Page />)
    expect(screen.getByRole("heading", { name: "Your documents" })).toBeInTheDocument()
  })
})
