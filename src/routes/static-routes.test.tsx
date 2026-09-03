import { describe, it, expect, vi, beforeAll } from "vitest"
import { render, screen } from "@testing-library/react"

const mockParams: Record<string, string> = { slug: "underleaf-how-it-works", topic: "getting-started" }

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: any) => ({ options }),
  Link: ({ children, ...props }: any) => <a href={props.to}>{children}</a>,
  Outlet: () => <div data-testid="outlet" />,
  useNavigate: () => vi.fn(),
  useParams: () => ({ ...mockParams }),
  lazyRouteComponent: (fn: any) => fn,
}))

vi.mock("@/components/app-sidebar", () => ({
  AppSidebar: () => <aside data-testid="sidebar" />,
}))

const components = new Map<string, any>()

const routePaths = [
  "./blog.index",
  "./blog.$slug",
  "./privacy",
  "./terms",
  "./compare-07",
  "./help/index",
  "./help.$topic",
]

beforeAll(async () => {
  for (const path of routePaths) {
    const mod = await import(path)
    const raw = mod.Route.options.component as any
    let Component: any
    if (typeof raw === "function") {
      try {
        const res = raw()
        if (res && typeof res.then === "function") {
          const resolved = await res
          Component = resolved?.component || resolved?.default || resolved || raw
        } else {
          Component = raw
        }
      } catch {
        Component = raw
      }
    } else {
      Component = raw
    }
    components.set(path, Component)
  }
}, 30_000)

function renderRoute(path: string) {
  const Component = components.get(path)
  return render(<Component />)
}

describe("static routes", () => {
  it("blog index lists blog posts", async () => {
    await renderRoute("./blog.index")
    expect(screen.getByRole("heading", { name: /blog/i })).toBeInTheDocument()
    expect(screen.getAllByText(/read more/i).length).toBeGreaterThan(0)
  })

  it("blog post page renders a post and its TOC", async () => {
    await renderRoute("./blog.$slug")
    expect(screen.getByText(/on this page/i)).toBeInTheDocument()
  })

  it("blog post page renders the not-found state for an unknown slug", async () => {
    mockParams.slug = "does-not-exist"
    await renderRoute("./blog.$slug")
    expect(screen.getByText(/post not found/i)).toBeInTheDocument()
  })

  it("privacy page renders the policy heading and sections", async () => {
    await renderRoute("./privacy")
    expect(screen.getByRole("heading", { name: /privacy policy/i })).toBeInTheDocument()
    expect(screen.getAllByText(/document storage/i).length).toBeGreaterThan(0)
  })

  it("terms page renders the terms heading", async () => {
    await renderRoute("./terms")
    expect(screen.getByRole("heading", { name: /terms of service/i })).toBeInTheDocument()
  })

  it("compare page renders both products", async () => {
    await renderRoute("./compare-07")
    expect(screen.getByText("Underleaf")).toBeInTheDocument()
    expect(screen.getByText("Overleaf")).toBeInTheDocument()
  })

  it("help index renders the help center", async () => {
    await renderRoute("./help/index")
    expect(screen.getAllByText(/help center/i).length).toBeGreaterThan(0)
  })

  it("help topic renders a guide", async () => {
    mockParams.topic = "getting-started"
    await renderRoute("./help.$topic")
    expect(screen.getAllByText(/getting started/i).length).toBeGreaterThan(0)
  })
})
