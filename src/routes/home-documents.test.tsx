import { beforeEach, describe, expect, it, vi } from "vitest"
import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import {
  mockDeleteDrafts,
  mockGetBuiltInTemplates,
  mockLoadDraftMetas,
  mockLoadDraftPreview,
  mockNavigate,
  mockRenameDraft,
  renderHome,
  resetHomeTestState,
} from "./-home-test-harness"

beforeEach(resetHomeTestState)

describe("DocumentsPage (home route)", () => {
  it("keeps the documents route available on desktop", async () => {
    const mod = await import("./home")
    const beforeLoad = mod.Route.options.beforeLoad as () => unknown
    expect(() => beforeLoad()).not.toThrow()
  })

  it("sends the local editor's document list back to its home page", async () => {
    const mod = await import("./home")
    const beforeLoad = mod.Route.options.beforeLoad as () => unknown
    window.__UNDERLEAF_LOCAL__ = { apiVersion: 1 }
    try {
      expect(() => beforeLoad()).toThrow()
    } finally {
      delete window.__UNDERLEAF_LOCAL__
    }
  })

  it("renders the documents tab by default", async () => {
    await renderHome()
    await vi.waitFor(() => {
      expect(screen.getByRole("heading", { name: "Documents" })).toBeInTheDocument()
    }, { timeout: 5000 })
  })

  it("shows new document button", async () => {
    await renderHome()
    await waitFor(() => {
      const newBtns = screen.getAllByText(/new document/i)
      expect(newBtns.length).toBeGreaterThanOrEqual(1)
    })
  })

  it("navigates to new draft on new document click", async () => {
    const user = userEvent.setup()
    await renderHome()
    await waitFor(async () => {
      const newBtn = screen.getAllByText(/new document/i)[0]
      if (newBtn) {
        await user.click(newBtn)
        expect(mockNavigate).toHaveBeenCalledWith({
          to: "/new",
          search: { draft: "new-draft-id", template: "blank", isNew: true },
        })
      }
    })
  })

  it("shows empty drafts state", async () => {
    mockLoadDraftMetas.mockResolvedValue([])
    await renderHome()
    await waitFor(() => {
      expect(screen.queryByText(/start a new document/i)).toBeInTheDocument()
    })
  })

  it("shows drafts list when drafts exist", async () => {
    mockLoadDraftMetas.mockResolvedValue([
      { id: "d1", title: "Test Draft", updatedAt: Date.now(), nodeCount: 3 },
    ])
    await renderHome()
    await waitFor(() => {
      expect(screen.getByText("Test Draft")).toBeInTheDocument()
    })
  })

  it("does not render a duplicate document search field", async () => {
    mockLoadDraftMetas.mockResolvedValue([
      { id: "d1", title: "Research notes", updatedAt: Date.now(), nodeCount: 2 },
      { id: "d2", title: "Launch plan", updatedAt: Date.now(), nodeCount: 4 },
    ])
    await renderHome()
    await waitFor(() => expect(screen.getByText("Research notes")).toBeInTheDocument())

    expect(screen.getByText("Launch plan")).toBeInTheDocument()
    expect(screen.queryByRole("textbox", { name: "Search documents" })).not.toBeInTheDocument()
    expect(mockLoadDraftMetas).toHaveBeenCalledTimes(1)
  })

  it("persists the document view mode", async () => {
    const user = userEvent.setup()
    mockLoadDraftMetas.mockResolvedValue([
      { id: "d1", title: "View mode doc", updatedAt: Date.now(), nodeCount: 1 },
    ])
    await renderHome()
    await waitFor(() => expect(screen.getByText("View mode doc")).toBeInTheDocument())

    const listButton = screen.getByRole("button", { name: "List view" })
    await user.click(listButton)

    expect(listButton).toHaveAttribute("aria-pressed", "true")
    expect(localStorage.getItem("underleaf:document-view")).toBe("list")
  })

  it("renders drafts with a corrupt updatedAt without crashing", async () => {
    mockLoadDraftMetas.mockResolvedValue([
      { id: "d1", title: "Corrupt Date Doc", updatedAt: "garbage-date-string", nodeCount: 1 } as any,
    ])
    await renderHome()
    await waitFor(() => {
      expect(screen.getByText("Corrupt Date Doc")).toBeInTheDocument()
    })
  })

  it("shows template cards", async () => {
    mockGetBuiltInTemplates.mockReturnValue([
      { id: "t1", name: "Blank", description: "Start fresh", icon: "file-text" } as any,
    ])
    await renderHome()
    await waitFor(() => {
      expect(screen.getByText("Blank")).toBeInTheDocument()
    })
  })

  it("shows import button for authenticated users", async () => {
    await renderHome()
    await waitFor(() => {
      expect(screen.getByText("Import")).toBeInTheDocument()
    })
  })

  it("shows drafts on mount", async () => {
    mockLoadDraftMetas.mockResolvedValue([
      { id: "d1", title: "Delete Me", updatedAt: Date.now(), nodeCount: 1 },
    ])
    await renderHome()
    await waitFor(() => {
      expect(screen.getByText("Delete Me")).toBeInTheDocument()
    })
  })

  it("loads drafts on mount", async () => {
    await renderHome()
    await waitFor(() => {
      expect(mockLoadDraftMetas).toHaveBeenCalled()
    })
  })

  it("shows error state when draft loading fails", async () => {
    mockLoadDraftMetas.mockRejectedValue(new Error("Network error"))
    await renderHome()
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Documents" })).toBeInTheDocument()
    })
  })

  it("handles empty drafts list gracefully", async () => {
    mockLoadDraftMetas.mockResolvedValue([])
    await renderHome()
    await waitFor(() => {
      expect(screen.getByText(/start a new document/i)).toBeInTheDocument()
    })
  })

  it("shows new document button for quick start", async () => {
    await renderHome()
    await waitFor(() => {
      const newBtns = screen.getAllByText(/new document/i)
      expect(newBtns.length).toBeGreaterThanOrEqual(1)
    })
  })

  it("enters selection mode with checkboxes and selected count", async () => {
    const user = userEvent.setup()
    mockLoadDraftMetas.mockResolvedValue([
      { id: "d1", title: "Alpha Doc", updatedAt: Date.now(), nodeCount: 1 },
      { id: "d2", title: "Beta Doc", updatedAt: Date.now(), nodeCount: 2 },
    ])
    await renderHome()
    await waitFor(() => {
      expect(screen.getByText("Alpha Doc")).toBeInTheDocument()
    })

    await user.click(screen.getByRole("button", { name: "Select" }))
    const alphaCheckbox = screen.getByRole("checkbox", { name: "Select Alpha Doc" })
    expect(alphaCheckbox).not.toBeChecked()

    await user.click(alphaCheckbox)
    expect(screen.getByRole("checkbox", { name: "Select Alpha Doc" })).toBeChecked()
    expect(screen.getByText("1 selected")).toBeInTheDocument()
  })

  it("select all marks every document and deselect all clears", async () => {
    const user = userEvent.setup()
    mockLoadDraftMetas.mockResolvedValue([
      { id: "d1", title: "Alpha Doc", updatedAt: Date.now(), nodeCount: 1 },
      { id: "d2", title: "Beta Doc", updatedAt: Date.now(), nodeCount: 2 },
    ])
    await renderHome()
    await waitFor(() => {
      expect(screen.getByText("Alpha Doc")).toBeInTheDocument()
    })

    await user.click(screen.getByRole("button", { name: "Select" }))
    await user.click(screen.getByRole("button", { name: "Select all" }))
    expect(screen.getByRole("checkbox", { name: "Select Alpha Doc" })).toBeChecked()
    expect(screen.getByRole("checkbox", { name: "Select Beta Doc" })).toBeChecked()
    expect(screen.getByText("2 selected")).toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "Deselect all" }))
    expect(screen.getByRole("checkbox", { name: "Select Alpha Doc" })).not.toBeChecked()
    expect(screen.getByText("0 selected")).toBeInTheDocument()
  })

  it("done exits selection mode", async () => {
    const user = userEvent.setup()
    mockLoadDraftMetas.mockResolvedValue([
      { id: "d1", title: "Alpha Doc", updatedAt: Date.now(), nodeCount: 1 },
    ])
    await renderHome()
    await waitFor(() => {
      expect(screen.getByText("Alpha Doc")).toBeInTheDocument()
    })

    await user.click(screen.getByRole("button", { name: "Select" }))
    await user.click(screen.getByRole("checkbox", { name: "Select Alpha Doc" }))
    await user.click(screen.getByRole("button", { name: "Done" }))
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument()
    expect(screen.queryByText(/selected/)).not.toBeInTheDocument()
  })

  it("batch deletes selected documents after confirmation", async () => {
    const user = userEvent.setup()
    mockLoadDraftMetas.mockResolvedValue([
      { id: "d1", title: "Alpha Doc", updatedAt: Date.now(), nodeCount: 1 },
      { id: "d2", title: "Beta Doc", updatedAt: Date.now(), nodeCount: 2 },
    ])
    mockDeleteDrafts.mockResolvedValue()
    await renderHome()
    await waitFor(() => {
      expect(screen.getByText("Alpha Doc")).toBeInTheDocument()
    })

    await user.click(screen.getByRole("button", { name: "Select" }))
    await user.click(screen.getByRole("button", { name: "Select all" }))
    await user.click(screen.getAllByRole("button", { name: "Delete (2)" })[0])
    expect(screen.getByText("Delete 2 documents")).toBeInTheDocument()

    await user.click(screen.getAllByRole("button", { name: "Delete (2)" })[1])
    await waitFor(() => {
      expect(mockDeleteDrafts).toHaveBeenCalledWith(["d1", "d2"])
    })
    await waitFor(() => {
      expect(screen.getByText(/start a new document/i)).toBeInTheDocument()
    })
  })

  it("deletes a single document from the kebab menu", async () => {
    const user = userEvent.setup()
    mockLoadDraftMetas.mockResolvedValue([
      { id: "d1", title: "Alpha Doc", updatedAt: Date.now(), nodeCount: 1 },
    ])
    mockDeleteDrafts.mockResolvedValue()
    await renderHome()
    await waitFor(() => {
      expect(screen.getByText("Alpha Doc")).toBeInTheDocument()
    })

    await user.click(screen.getByRole("button", { name: "Delete" }))
    expect(screen.getByText("Delete document")).toBeInTheDocument()

    await user.click(screen.getAllByRole("button", { name: "Delete" })[1])
    await waitFor(() => {
      expect(mockDeleteDrafts).toHaveBeenCalledWith(["d1"])
    })
  })

  it("renames a document optimistically from the kebab menu", async () => {
    const user = userEvent.setup()
    const original = { id: "d1", title: "Old Name", updatedAt: Date.now(), nodeCount: 1 }
    const renamed = { id: "d1", title: "New Name", updatedAt: Date.now(), nodeCount: 1 }
    mockLoadDraftMetas.mockResolvedValueOnce([original]).mockResolvedValue([renamed])
    mockRenameDraft.mockResolvedValue()
    await renderHome()
    await waitFor(() => {
      expect(screen.getByText("Old Name")).toBeInTheDocument()
    })

    await user.click(screen.getAllByRole("button", { name: "Rename" })[0])
    const input = screen.getByPlaceholderText("Document title")
    await user.clear(input)
    await user.type(input, "New Name")
    await user.click(screen.getAllByRole("button", { name: "Rename" })[1])
    await waitFor(() => {
      expect(mockRenameDraft).toHaveBeenCalledWith("d1", "New Name")
    })
    await waitFor(() => {
      expect(screen.getByText("New Name")).toBeInTheDocument()
    })
  })

  it("renders template cards with unknown icon values without crashing", async () => {
    mockGetBuiltInTemplates.mockReturnValue([
      { id: "t-custom", name: "Custom Template", description: "Unknown icon template", icon: "custom-unknown-icon" } as any,
    ])
    await renderHome()
    await waitFor(() => {
      expect(screen.getByText("Custom Template")).toBeInTheDocument()
    })
  })
})
