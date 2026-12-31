import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it, vi } from "vitest"
import { MobileSections } from "./mobile-sections"

it("opens at the active section, restores focus after Escape and picks by keyboard", async () => {
  const user = userEvent.setup()
  const pick = vi.fn()
  const sections = Array.from({ length: 14 }, (_, n) => ({ key: String(n), title: `Heading ${n}`, active: n === 12 }))
  render(<MobileSections label="On this page" sections={sections} onPick={pick} />)
  const trigger = screen.getByRole("button", { name: "Sections" })
  await user.tab()
  await user.keyboard("{Enter}")
  expect(await screen.findByRole("dialog", { name: "On this page" })).toBeVisible()
  await waitFor(() => expect(screen.getByText("Heading 12")).toHaveFocus())
  await user.keyboard("{Escape}")
  await waitFor(() => expect(trigger).toHaveFocus())
  expect(pick).not.toHaveBeenCalled()
  await user.keyboard("{Enter}")
  await waitFor(() => expect(screen.getByText("Heading 12")).toHaveFocus())
  await user.keyboard("{Tab}{Enter}")
  expect(pick).toHaveBeenCalledWith("13")
})
