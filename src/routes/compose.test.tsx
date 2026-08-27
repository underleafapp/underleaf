import { describe, expect, it, beforeAll, beforeEach, vi } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

// The real createFileRoute requires an active router/generator context; other
// route tests in this repo stub it the same way. The page component itself is
// rendered for real, including platejs.
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  lazyRouteComponent: (fn: unknown) => fn,
  Link: (props: Record<string, unknown>) => <a {...props} />,
  redirect: () => undefined,
}))

// @platejs/math ships an ESM chunk whose top-level `import "katex/dist/katex.min.css"`
// cannot be loaded natively by Node while the package stays externalized under
// Vitest ("Unknown file extension .css"). Stubbing the two entry points keeps
// that chunk out of the test graph; the smoke test does not exercise math
// rendering. react-tweet has the same problem (CSS-module imports in its
// theme files).
vi.mock("@platejs/math", async () => {
  // Build the stubs with plate's own factories so they pass internal plugin
  // validation exactly like the real ones.
  const { createSlatePlugin } = await import("platejs")
  const stub = (key: string) => createSlatePlugin({ key })
  return {
    BaseEquationPlugin: stub("equation"),
    BaseInlineEquationPlugin: stub("inline_equation"),
    MathRules: { markdown: () => [] },
    insertEquation: vi.fn(),
    insertInlineEquation: vi.fn(),
    getEquationHtml: () => "",
  }
})

vi.mock("@platejs/math/react", async () => {
  const { createPlatePlugin } = await import("platejs/react")
  return {
    EquationPlugin: createPlatePlugin({ key: "equation" }),
    InlineEquationPlugin: createPlatePlugin({ key: "inline_equation" }),
    useEquationElement: () => undefined,
    useEquationInput: () => undefined,
  }
})

vi.mock("react-tweet", () => ({
  Tweet: () => null,
  EmbeddedTweet: () => null,
}))

// V2 cloud storage: hydrate the route from a seeded Plate value rather than
// hitting a network. Persistence itself is covered by the storage tests.
vi.mock("@/editor/document/storage", async () => {
  const actual = await vi.importActual<typeof import("@/editor/document/storage")>("@/editor/document/storage")
  const { sampleDocumentValue } = await import("@/editor/document/sample")
  const sample = {
    version: 2,
    id: "test-1",
    title: "Untitled document",
    content: JSON.parse(JSON.stringify(sampleDocumentValue)),
    variables: [],
    publishing: {},
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
  return {
    ...actual,
    loadDocumentV2: vi.fn(async () => ({ ok: true, document: sample, cloudVersion: 3 })),
    saveDocumentV2: vi.fn(async () => ({ version: 4 })),
    saveDocumentSnapshot: vi.fn(async () => "snap-1"),
  }
})

import { TooltipProvider } from "@/components/ui/plate/tooltip"
import { useDocumentStore } from "@/editor/document/store"
import { Route } from "./compose"

// With autoCodeSplitting the router plugin rewrites `component` into a loader
// returning `{ component }`; resolve it like settings.test.tsx does.
let ComposePage: React.ComponentType

beforeAll(async () => {
  const raw = Route.options.component as any
  if (typeof raw === "function") {
    try {
      const res = raw()
      if (res && typeof res.then === "function") {
        const resolved = await res
        ComposePage = resolved?.component || resolved?.default || resolved || raw
      } else {
        ComposePage = raw
      }
    } catch {
      ComposePage = raw
    }
  } else {
    ComposePage = raw
  }
}, 30_000)

beforeEach(() => {
  window.history.replaceState({}, "", "/compose?draft=test-1")
  useDocumentStore.setState({
    isLoaded: false,
    errorReason: null,
    id: "",
    title: "Untitled document",
    publishing: {},
    variables: [],
    saveStatus: "idle",
    globalRevision: 0,
    savedRevision: 0,
    createdAt: null,
    cloudVersion: undefined,
  })
})

function renderPage() {
  return render(
    <TooltipProvider>
      <ComposePage />
    </TooltipProvider>,
  )
}

describe("ComposePage", () => {
  it("renders the title input after hydration", async () => {
    renderPage()
    const title = await screen.findByLabelText("Document title")
    expect(title).toHaveValue("Untitled document")
  })

  it("renders the sample heading content", async () => {
    renderPage()
    // The heading text also appears in the TOC block's generated list.
    await waitFor(() => {
      expect(screen.getAllByText("Welcome to Underleaf").length).toBeGreaterThanOrEqual(1)
    })
  })

  it("renders the fixed toolbar from FixedToolbarKit", async () => {
    renderPage()
    // FixedToolbar wraps Radix ToolbarPrimitive.Root -> role="toolbar"
    await waitFor(() => {
      expect(screen.getByRole("toolbar")).toBeInTheDocument()
    })
  })

  it("renders the callout block", async () => {
    renderPage()
    expect(await screen.findByText("A callout — click the icon to change it.")).toBeInTheDocument()
  })

  it("renders a Slate editable surface", async () => {
    const { container } = renderPage()
    await waitFor(() => {
      expect(container.querySelector("[data-slate-editor='true']")).not.toBeNull()
    })
  })

  it("accepts real keyboard input and marks the document dirty", async () => {
    const user = userEvent.setup()
    const { container } = renderPage()
    const initialRevision = useDocumentStore.getState().globalRevision
    const editable = await waitFor(() => {
      const element = container.querySelector<HTMLElement>("[data-slate-editor='true']")
      expect(element).not.toBeNull()
      return element as HTMLElement
    })
    await user.click(editable)
    await user.keyboard("{Control>}a{/Control}fast editor input")

    expect(editable.textContent).toContain("fast editor input")
    await waitFor(() => {
      const state = useDocumentStore.getState()
      expect(state.globalRevision).toBeGreaterThan(initialRevision)
    })
  })

  it("round-trips a typed edit through keyboard undo and redo", async () => {
    const user = userEvent.setup()
    const { container } = renderPage()
    const editable = await waitFor(() => {
      const element = container.querySelector<HTMLElement>("[data-slate-editor='true']")
      expect(element).not.toBeNull()
      return element as HTMLElement
    })
    const originalText = editable.textContent ?? ""

    await user.click(editable)
    await user.keyboard("{Control>}a{/Control}undoable editor input")
    expect(editable.textContent).toContain("undoable editor input")

    await user.keyboard("{Control>}z{/Control}")
    await waitFor(() => {
      expect(editable.textContent).toBe(originalText)
    })

    await user.keyboard("{Control>}{Shift>}z{/Shift}{/Control}")
    await waitFor(() => {
      expect(editable.textContent).toContain("undoable editor input")
    })
  })
})
