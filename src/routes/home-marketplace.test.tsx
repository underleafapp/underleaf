import { beforeEach, describe, expect, it } from "vitest"
import { fireEvent, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import {
  mockListMarketplaceTemplates,
  renderHome,
  resetHomeTestState,
} from "./-home-test-harness"

beforeEach(resetHomeTestState)

describe("DocumentsPage marketplace", () => {
  it("renders templates tab", async () => {
    const user = userEvent.setup()
    await renderHome()
    const templatesTab = screen.getByRole("button", { name: /more templates/i })
    await user.click(templatesTab)
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Templates" })).toBeInTheDocument()
    })
  })

  it("keeps an older marketplace response from replacing a newer filter result", async () => {
    const user = userEvent.setup()
    let resolveFirst: (value: { templates: any[]; nextCursor: null }) => void = () => {}
    const first = new Promise<{ templates: any[]; nextCursor: null }>((resolve) => { resolveFirst = resolve })
    mockListMarketplaceTemplates
      .mockReturnValueOnce(first)
      .mockResolvedValueOnce({ templates: [{ id: "current", name: "Current filter", content: [] } as any], nextCursor: null })

    await renderHome()
    fireEvent.click(screen.getByText("More templates"))
    await waitFor(() => expect(mockListMarketplaceTemplates).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByRole("button", { name: "Academic" }))
    await waitFor(() => expect(mockListMarketplaceTemplates).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.getByText("Current filter")).toBeInTheDocument())

    resolveFirst({ templates: [{ id: "stale", name: "Stale filter", content: [] } as any], nextCursor: null })
    await Promise.resolve()
    expect(screen.queryByText("Stale filter")).not.toBeInTheDocument()
  })
})
