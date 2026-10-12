import { act, cleanup, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { resetDocumentStore, useDocumentStore } from "@/editor/document/store"
import { ExternalChangeIndicator } from "./external-change-indicator"

beforeEach(() => { vi.useFakeTimers(); resetDocumentStore() })
afterEach(() => { cleanup(); vi.useRealTimers(); resetDocumentStore() })
it("shows an acknowledged revision briefly without clearing a newer update", () => {
  useDocumentStore.getState().setExternalChange({ actor: "Codex", version: 2, operationId: "edit-2" })
  render(<ExternalChangeIndicator />)
  expect(screen.getByRole("status")).toHaveTextContent("Updated from Codex")
  expect(screen.getByRole("status")).toHaveAttribute("title", "Saved version 2 · edit-2")
  act(() => vi.advanceTimersByTime(5_000))
  act(() => useDocumentStore.getState().setExternalChange({ actor: "CLI", version: 3 }))
  act(() => vi.advanceTimersByTime(1_000))
  expect(screen.getByRole("status")).toHaveTextContent("Updated from CLI")
  act(() => vi.advanceTimersByTime(5_000))
  expect(screen.queryByRole("status")).toBeNull()
  expect(useDocumentStore.getState().externalChange).toBeNull()
})
it("clears activity when switching documents", () => {
  useDocumentStore.getState().setExternalChange({ actor: "Codex", version: 2 })
  render(<ExternalChangeIndicator />)
  act(() => resetDocumentStore())
  expect(screen.queryByRole("status")).toBeNull()
})
