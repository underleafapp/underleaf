import { describe, expect, it, beforeAll, beforeEach, vi } from "vitest"
import { StrictMode } from "react"
import { act, render, screen, waitFor } from "@testing-library/react"

// The real createFileRoute requires an active router/generator context; other
// route tests in this repo stub it the same way. The page component itself is
// rendered for real, including platejs.
const { navigateMock, blockerMock } = vi.hoisted(() => ({ navigateMock: vi.fn(), blockerMock: vi.fn() }))

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({
    options,
    useSearch: () => {
      const params = new URLSearchParams(window.location.search)
      return {
        draft: params.get("draft") ?? undefined,
        template: params.get("template") ?? undefined,
        upgrade: params.get("upgrade") ?? undefined,
        isNew: params.get("isNew") === "true" || params.get("isNew") === "1",
      }
    },
  }),
  lazyRouteComponent: (fn: unknown) => fn,
  Link: (props: Record<string, unknown>) => <a {...props} />,
  useNavigate: () => navigateMock,
  useBlocker: blockerMock,
  useLocation: () => ({ pathname: "/new", search: "?draft=test-1" }),
  redirect: () => undefined,
}))

// @platejs/math ships an ESM chunk whose top-level `import "katex/dist/katex.min.css"`
// cannot be loaded natively by Node while the package stays externalized under
// Vitest ("Unknown file extension .css"). Stubbing the two entry points keeps
// that chunk out of the test graph; these smoke tests do not exercise math
// rendering. react-tweet has the same problem (CSS-module imports in its
// theme files).
vi.mock("@platejs/math", async () => {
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
const { loadDocumentV2Mock, saveDocumentV2Mock, saveDocumentSnapshotMock } = vi.hoisted(() => ({
  loadDocumentV2Mock: vi.fn(),
  saveDocumentV2Mock: vi.fn(),
  saveDocumentSnapshotMock: vi.fn(),
}))

vi.mock("@/editor/document/storage", async () => {
  const actual = await vi.importActual<typeof import("@/editor/document/storage")>("@/editor/document/storage")
  return {
    ...actual,
    loadDocumentV2: loadDocumentV2Mock,
    saveDocumentV2: saveDocumentV2Mock,
    saveDocumentSnapshot: saveDocumentSnapshotMock,
  }
})

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { toast } from "sonner"
import { TooltipProvider } from "@/components/ui/plate/tooltip"
import { useDocumentStore } from "@/editor/document/store"
import { DEFAULT_WORKSPACE_PANELS, useEditorUIStore } from "@/lib/editor-ui-store"
import type { UnderleafDocument } from "@/editor/document/schema"
import { Route } from "./new"
import { registerDocumentSwitchFlush } from "@/editor/document/document-switch-lifecycle"

function workspaceWithEditor() {
  return [
    ...DEFAULT_WORKSPACE_PANELS.map((panel) => ({ ...panel, tabs: [...panel.tabs] })),
    { id: "editor-panel", tabs: ["editor"] as const, activeTab: "editor" as const },
  ]
}

function seededDocument(): UnderleafDocument {
  return {
    version: 2,
    id: "test-1",
    title: "Untitled document",
    content: [
      { id: "node-1", type: "p", children: [{ text: "Hello Plate-native /new" }] },
    ],
    variables: [],
    publishing: {},
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
}

// With autoCodeSplitting the router plugin rewrites `component` into a loader
// returning `{ component }`; resolve it like the other route smoke tests do.
let NewPage: React.ComponentType

beforeAll(async () => {
  const raw = Route.options.component as any
  if (typeof raw === "function") {
    try {
      const res = raw()
      if (res && typeof res.then === "function") {
        const resolved = await res
        NewPage = resolved?.component || resolved?.default || resolved || raw
      } else {
        NewPage = raw
      }
    } catch {
      NewPage = raw
    }
  } else {
    NewPage = raw
  }
}, 60_000)

beforeEach(() => {
  window.history.replaceState({}, "", "/new?draft=test-1")
  navigateMock.mockReset()
  blockerMock.mockClear()
  vi.spyOn(toast, "error").mockImplementation(() => "" as any)
  loadDocumentV2Mock.mockReset()
  loadDocumentV2Mock.mockResolvedValue({ ok: true, document: seededDocument(), cloudVersion: 3 })
  saveDocumentV2Mock.mockReset()
  saveDocumentV2Mock.mockResolvedValue({ version: 4 })
  saveDocumentSnapshotMock.mockReset()
  saveDocumentSnapshotMock.mockResolvedValue("snap-1")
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
  useEditorUIStore.setState({ workspacePanels: workspaceWithEditor() })
})

function renderPage(strictMode = false) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const page = <NewPage />
  return render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        {strictMode ? <StrictMode>{page}</StrictMode> : page}
      </TooltipProvider>
    </QueryClientProvider>,
  )
}

describe("/new route", () => {
  it("blocks departure after failed saving while allowing same-draft search changes", async () => {
    renderPage()
    await screen.findByText("Hello Plate-native /new")
    const flush = vi.fn(async () => false)
    const release = registerDocumentSwitchFlush("test-1", flush)
    act(() => useDocumentStore.getState().touchContent())
    const { shouldBlockFn, enableBeforeUnload } = blockerMock.mock.calls.at(-1)![0]
    expect(enableBeforeUnload).toBe(false)
    const current = { pathname: "/new", search: { draft: "test-1" } }
    await expect(shouldBlockFn({ current, next: { pathname: "/", search: {} } })).resolves.toBe(true)
    await expect(shouldBlockFn({ current, next: { pathname: "/new", search: { draft: "test-1", isNew: true } } })).resolves.toBe(false)
    expect(flush).toHaveBeenCalledOnce()
    release()
    act(() => useDocumentStore.getState().markSaved())
  })
  describe("validateSearch", () => {
    const validateSearch = Route.options.validateSearch as (s: Record<string, unknown>) => unknown

    it("extracts string params", () => {
      expect(validateSearch({ draft: "d1", template: "t1", upgrade: "1" })).toEqual({
        draft: "d1",
        template: "t1",
        upgrade: "1",
      })
    })

    it("ignores non-string values", () => {
      expect(validateSearch({ draft: 42, template: undefined, upgrade: ["1"] })).toEqual({})
    })
  })

  it("renders the hydrated document", async () => {
    renderPage()
    expect(await screen.findByText("Untitled document")).toBeInTheDocument()
    expect(loadDocumentV2Mock).toHaveBeenCalledWith("test-1", expect.objectContaining({ signal: expect.any(AbortSignal) }))
  })

  it("renders hydrated Plate content on a Slate editable surface", async () => {
    const { container } = renderPage()
    await waitFor(() => {
      expect(container.querySelector("[data-slate-editor='true']")).not.toBeNull()
    })
    expect(screen.getAllByText("Hello Plate-native /new").length).toBeGreaterThanOrEqual(1)
  })

  it("exposes a persistent saved status after hydration", async () => {
    renderPage()
    await screen.findByText("Untitled document")
    await waitFor(() => {
      expect(useDocumentStore.getState().saveStatus).toBe("saved")
    })
  })

  it("keeps unavailable recovery actions accessible without offering remote overwrite", async () => {
    renderPage()
    await screen.findByText("Hello Plate-native /new")
    act(() => useDocumentStore.setState({ remoteAvailability: "trashed", saveStatus: "conflict" }))
    expect(await screen.findByRole("button", { name: "Save a copy" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Export a copy" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Leave document" })).toBeInTheDocument()
    expect(screen.getByText("Hello Plate-native /new")).toBeInTheDocument()
    expect(screen.queryByRole("dialog", { name: "Document conflict" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Overwrite remote" })).not.toBeInTheDocument()
    expect(screen.getByText("Document editing is temporarily locked.")).toBeInTheDocument()
  })

  it("shows the terminal unsupported-format notice for legacy documents", async () => {
    loadDocumentV2Mock.mockResolvedValue({ ok: false, reason: "legacy-format" })
    renderPage()
    expect(await screen.findByText("Unsupported legacy format")).toBeInTheDocument()
  })

  it("shows the error notice for unloadable documents", async () => {
    loadDocumentV2Mock.mockResolvedValue({ ok: false, reason: "network", message: "offline" })
    renderPage()
    expect(await screen.findByText("Unable to open document")).toBeInTheDocument()
  })

  it("does not replace a missing existing document with a blank draft", async () => {
    loadDocumentV2Mock.mockResolvedValue({ ok: false, reason: "not-found" })
    renderPage()
    await screen.findByText("Unable to open document")
    expect(saveDocumentV2Mock).not.toHaveBeenCalled()
  })

  it("creates and persists a fresh document without error toast when isNew is true", async () => {
    window.history.replaceState({}, "", "/new?draft=fresh-1&isNew=true")
    loadDocumentV2Mock.mockResolvedValue({ ok: false, reason: "not-found" })
    renderPage()
    await screen.findByText("Untitled document")
    await waitFor(() => {
      expect(saveDocumentV2Mock).toHaveBeenCalledTimes(1)
    })
    const saved = saveDocumentV2Mock.mock.calls[0][0] as UnderleafDocument
    expect(saved.version).toBe(2)
    expect(saved.id).toBe("fresh-1")
    expect(loadDocumentV2Mock).toHaveBeenCalledWith("fresh-1", expect.objectContaining({ retryNotFound: false }))
    expect(toast.error).not.toHaveBeenCalled()
  })

  it("treats a concrete draft id as authoritative over stale creation flags", async () => {
    window.history.replaceState({}, "", "/new?draft=fresh-1&template=welcome&isNew=true")
    loadDocumentV2Mock.mockResolvedValue({
      ok: true,
      cloudVersion: 4,
      document: { ...seededDocument(), id: "fresh-1", title: "Existing", content: [{ id: "p-1", type: "p", children: [{ text: "Existing content" }] }] },
    })

    renderPage(true)

    await screen.findByText("Existing")
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith(expect.objectContaining({
      to: "/new",
      replace: true,
      search: expect.any(Function),
    })))
    const navigation = navigateMock.mock.calls.at(-1)?.[0] as { search: (previous: Record<string, unknown>) => Record<string, unknown> }
    expect(navigation.search({ draft: "fresh-1", template: "welcome", isNew: true })).toEqual({
      draft: "fresh-1",
      template: undefined,
      isNew: undefined,
    })
    expect(saveDocumentV2Mock).not.toHaveBeenCalled()
    expect(loadDocumentV2Mock).toHaveBeenCalledWith("fresh-1", expect.any(Object))
    expect(screen.getByText("Existing content")).toBeInTheDocument()
  })

  it("starts with Editor and PDF Preview visible and no AI Agent tab", async () => {
    useEditorUIStore.setState({ workspacePanels: DEFAULT_WORKSPACE_PANELS.map((panel) => ({ ...panel, tabs: [...panel.tabs] })) })
    renderPage()

    expect(await screen.findByRole("region", { name: "Editor panel" })).toBeInTheDocument()
    expect(screen.queryByRole("tab", { name: "AI Agent" })).not.toBeInTheDocument()
    // Panels with a single view show no tab pills, so the preview shows up as its own panel.
    expect(screen.getByRole("region", { name: "Preview panel" })).toBeInTheDocument()
  })
})
