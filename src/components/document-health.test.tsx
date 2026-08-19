import { fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { DocumentHealth } from "@/components/document-health"
import { defaultPdfOptions } from "@/lib/pdf-options"
import { useCompileStore } from "@/lib/compile-store"
import { useDraftStore } from "@/lib/draft-store"
import { useUploadStore } from "@/lib/upload-store"

vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: { plan: "free" } }) }))

describe("DocumentHealth", () => {
  beforeEach(() => {
    useDraftStore.getState().resetDraftStore()
    useDraftStore.setState({ title: "Document", pdfOptions: defaultPdfOptions, saveStatus: "saved", blocks: [] })
    useCompileStore.getState().resetCompile()
    useUploadStore.setState({ uploads: {} })
  })

  it("shows a ready state and usage when the document is healthy", async () => {
    render(<DocumentHealth onRetrySave={vi.fn()} />)
    fireEvent.click(screen.getByRole("button", { name: "Document health: Ready" }))

    expect(await screen.findByRole("dialog", { name: "Document health" })).toBeInTheDocument()
    expect(screen.getByText("Everything looks ready to compile and export.")).toBeInTheDocument()
    expect(screen.getByText("0 / 50")).toBeInTheDocument()
  })

  it("selects and scrolls to an affected block", async () => {
    useDraftStore.setState({
      blocks: [{ id: "ref-1", type: "ref", name: "Broken ref", data: { target: "missing" } }],
    })
    const target = document.createElement("div")
    target.dataset.editorBlockId = "ref-1"
    target.scrollIntoView = vi.fn()
    document.body.appendChild(target)

    render(<DocumentHealth onRetrySave={vi.fn()} />)
    fireEvent.click(screen.getByRole("button", { name: /Document health:/ }))
    fireEvent.click(await screen.findByRole("button", { name: "Open block" }))

    expect(useDraftStore.getState().selectedId).toBe("ref-1")
    await vi.waitFor(() => expect(target.scrollIntoView).toHaveBeenCalled())
    expect(target).toHaveFocus()
    target.remove()
  })

  it("shows background upload work in the trigger instead of Ready", () => {
    useDraftStore.setState({
      blocks: [{ id: "image", type: "image", data: { file: new File(["x"], "x.png"), preview: "blob:x", caption: "", width: "100%" } }],
    })
    useUploadStore.setState({
      uploads: { image: { blockId: "image", type: "draft-image", progress: 20, status: "uploading" } },
    })
    render(<DocumentHealth onRetrySave={vi.fn()} />)

    expect(screen.getByRole("button", { name: "Document health: Working" })).toBeInTheDocument()
  })

  it("offers an explicit retry after a save failure", async () => {
    const onRetrySave = vi.fn()
    useDraftStore.setState({ saveStatus: "error" })
    render(<DocumentHealth onRetrySave={onRetrySave} />)

    fireEvent.click(screen.getByRole("button", { name: "Document health: Save failed" }))
    fireEvent.click(await screen.findByRole("button", { name: "Retry save" }))
    expect(onRetrySave).toHaveBeenCalledOnce()
  })
})
