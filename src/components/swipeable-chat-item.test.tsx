import { describe, it, expect, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { SwipeableChatItem } from "./swipeable-chat-item"

describe("SwipeableChatItem", () => {
  it("renders its children", () => {
    render(<SwipeableChatItem onRename={vi.fn()} onDelete={vi.fn()}>Hello chat</SwipeableChatItem>)
    expect(screen.getByText("Hello chat")).toBeInTheDocument()
  })

  it("calls onRename when the rename action is clicked", async () => {
    const onRename = vi.fn()
    const user = userEvent.setup()
    render(<SwipeableChatItem onRename={onRename} onDelete={vi.fn()}>item</SwipeableChatItem>)
    const buttons = screen.getAllByRole("button")
    await user.click(buttons[0])
    expect(onRename).toHaveBeenCalledTimes(1)
  })

  it("calls onDelete when the delete action is clicked", async () => {
    const onDelete = vi.fn()
    const user = userEvent.setup()
    render(<SwipeableChatItem onRename={vi.fn()} onDelete={onDelete}>item</SwipeableChatItem>)
    const buttons = screen.getAllByRole("button")
    await user.click(buttons[1])
    expect(onDelete).toHaveBeenCalledTimes(1)
  })

  it("does not fire the parent action when clicking an action button", async () => {
    const onRename = vi.fn()
    const user = userEvent.setup()
    render(<SwipeableChatItem onRename={onRename} onDelete={vi.fn()}>item</SwipeableChatItem>)
    await user.click(screen.getAllByRole("button")[0])
    expect(onRename).toHaveBeenCalledTimes(1)
  })
})