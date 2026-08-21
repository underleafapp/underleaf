import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { useState } from "react"
import { render, screen, waitFor, fireEvent, act } from "@testing-library/react"
import { OnboardingTour } from "./onboarding-tour"
import {
  TOUR_BLOCK_ADDED_EVENT,
  TOUR_CHAT_SENT_EVENT,
  TOUR_COMPILE_EVENT,
  isTourCompleted,
  markTourCompleted,
} from "@/lib/onboarding"

vi.mock("@/lib/analytics", () => ({
  Analytics: {
    tourStarted: vi.fn(),
    tourCompleted: vi.fn(),
    tourSkipped: vi.fn(),
  },
}))

const { Analytics } = await import("@/lib/analytics")

const RECT = {
  top: 100,
  left: 100,
  right: 300,
  bottom: 140,
  x: 100,
  y: 100,
  width: 200,
  height: 40,
  toJSON: () => ({}),
}

function stubRect(el: Element): void {
  Object.defineProperty(el, "getBoundingClientRect", {
    configurable: true,
    value: () => ({ ...RECT }),
  })
}

function Anchors({ includeDock = true }: { includeDock?: boolean }) {
  return (
    <div>
      <div data-tour="toolbar">toolbar</div>
      {includeDock && <div data-tour="dock">dock</div>}
      <div data-tour="blocks-list">blocks</div>
      <div data-tour="compile">compile</div>
      <div data-tour="pdf-panel">pdf</div>
      <div data-tour="agent-input">agent input</div>
    </div>
  )
}

interface HarnessProps {
  ready?: boolean
  canAddBlocks?: boolean
  canChat?: boolean
  includeDock?: boolean
  initialOpen?: boolean
  autoStart?: boolean
  onStepActive?: (stepId: string) => void
  onEnd?: () => void
}

function Harness({ ready = true, canAddBlocks = true, canChat = true, includeDock = true, initialOpen = true, autoStart = true, onStepActive, onEnd }: HarnessProps) {
  const [open, setOpen] = useState(initialOpen)
  return (
    <div>
      <Anchors includeDock={includeDock} />
      <OnboardingTour ready={ready} canAddBlocks={canAddBlocks} canChat={canChat} open={open} onOpenChange={setOpen} onStepActive={onStepActive} onEnd={onEnd} autoStart={autoStart} />
    </div>
  )
}

function clickNext(): void {
  fireEvent.click(screen.getByRole("button", { name: "Next step" }))
}

function stubAllAnchors(): void {
  document.querySelectorAll("[data-tour]").forEach(stubRect)
}

function addBlockAction(): void {
  act(() => {
    window.dispatchEvent(new Event(TOUR_BLOCK_ADDED_EVENT))
  })
}

function compileAction(): void {
  act(() => {
    window.dispatchEvent(new Event(TOUR_COMPILE_EVENT))
  })
}

function sendChatAction(): void {
  act(() => {
    window.dispatchEvent(new Event(TOUR_CHAT_SENT_EVENT))
  })
}

function openCommandPalette(): void {
  fireEvent.keyDown(window, { key: "K", metaKey: true, shiftKey: true })
}

async function renderAtWelcome(opts: HarnessProps = {}): Promise<void> {
  render(<Harness {...opts} />)
  stubAllAnchors()
  await waitFor(() => expect(screen.getByText("Welcome to Underleaf")).toBeInTheDocument())
}

/** Walks through the action-gated dock and compile steps, ending on the agent step. */
async function advancePastGates(): Promise<void> {
  clickNext() // toolbar
  await waitFor(() => expect(screen.getByText("Everything starts here")).toBeInTheDocument())
  clickNext() // dock
  await waitFor(() => expect(screen.getByText("Add blocks from the dock")).toBeInTheDocument())
  addBlockAction()
  await waitFor(() => expect(screen.getByText("Edit & rearrange")).toBeInTheDocument())
  clickNext() // compile
  await waitFor(() => expect(screen.getByText("Compile to PDF")).toBeInTheDocument())
  compileAction()
  await waitFor(() => expect(screen.getByText("Live PDF preview")).toBeInTheDocument())
  clickNext() // agent
  await waitFor(() => expect(screen.getByText("Your AI co-writer")).toBeInTheDocument())
}

/** Navigates the full interactive flow to the final "done" step. */
async function reachDoneStep(): Promise<void> {
  await renderAtWelcome()
  await advancePastGates()
  sendChatAction()
  await waitFor(() => expect(screen.getByText("Command palette")).toBeInTheDocument())
  openCommandPalette()
  await waitFor(() => expect(screen.getByText("You're all set!")).toBeInTheDocument())
}

beforeEach(() => {
  localStorage.clear()
  vi.clearAllMocks()
  Element.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  vi.useRealTimers()
})

describe("OnboardingTour", () => {
  it("renders nothing when closed", () => {
    const { container } = render(<OnboardingTour ready={true} canAddBlocks={true} canChat={true} open={false} onOpenChange={() => {}} />)
    expect(container).toBeEmptyDOMElement()
  })

  it("shows the welcome step with all steps available", async () => {
    render(<Harness />)
    stubAllAnchors()
    await waitFor(() => expect(screen.getByRole("dialog", { name: "Welcome to Underleaf" })).toBeInTheDocument())
    expect(screen.getByRole("button", { name: "Next step" })).toBeEnabled()
    expect(screen.getByRole("button", { name: "Previous step" })).toBeDisabled()
    expect(screen.getByText("Skip")).toBeInTheDocument()
  })

  it("advances and goes back between steps", async () => {
    render(<Harness />)
    stubAllAnchors()
    await waitFor(() => expect(screen.getByText("Welcome to Underleaf")).toBeInTheDocument())

    clickNext()
    await waitFor(() => expect(screen.getByText("Everything starts here")).toBeInTheDocument())

    clickNext()
    await waitFor(() => expect(screen.getByText("Add blocks from the dock")).toBeInTheDocument())

    fireEvent.click(screen.getByRole("button", { name: "Previous step" }))
    await waitFor(() => expect(screen.getByText("Everything starts here")).toBeInTheDocument())
  })

  it("cuts a click-through hole in the backdrop over the anchored element", async () => {
    render(<Harness />)
    stubAllAnchors()
    await waitFor(() => expect(screen.getByText("Welcome to Underleaf")).toBeInTheDocument())

    // Centered step: full-dim backdrop without a hole.
    expect(document.querySelector(".bg-black\\/40")).not.toBeNull()

    clickNext() // toolbar (anchored)
    await waitFor(() => expect(screen.getByText("Everything starts here")).toBeInTheDocument())

    const backdrop = await waitFor(() => {
      const el = document.querySelector(".bg-black\\/45")
      expect(el).not.toBeNull()
      return el!
    })
    expect(backdrop.getAttribute("style")).toContain("clip-path")
    expect(backdrop.getAttribute("style")).toContain("polygon(evenodd")

    // The spotlight ring must never intercept clicks on the anchored element.
    expect(document.querySelector(".ring-2")?.classList.contains("pointer-events-none")).toBe(true)
  })

  it("blocks the dock step until a block is added", async () => {
    render(<Harness />)
    stubAllAnchors()
    await waitFor(() => expect(screen.getByText("Welcome to Underleaf")).toBeInTheDocument())

    clickNext()
    await waitFor(() => expect(screen.getByText("Everything starts here")).toBeInTheDocument())
    clickNext()
    await waitFor(() => expect(screen.getByText("Add blocks from the dock")).toBeInTheDocument())

    expect(screen.getByRole("button", { name: "Next step" })).toBeDisabled()
    expect(screen.getByText("Add a block to continue")).toBeInTheDocument()

    addBlockAction()
    await waitFor(() => expect(screen.getByText("Edit & rearrange")).toBeInTheDocument())
  })

  it("ArrowRight cannot skip the action-gated dock step", async () => {
    render(<Harness />)
    stubAllAnchors()
    await waitFor(() => expect(screen.getByText("Welcome to Underleaf")).toBeInTheDocument())

    clickNext()
    await waitFor(() => expect(screen.getByText("Everything starts here")).toBeInTheDocument())
    clickNext()
    await waitFor(() => expect(screen.getByText("Add blocks from the dock")).toBeInTheDocument())

    fireEvent.keyDown(window, { key: "ArrowRight" })
    expect(screen.getByText("Add blocks from the dock")).toBeInTheDocument()

    addBlockAction()
    await waitFor(() => expect(screen.getByText("Edit & rearrange")).toBeInTheDocument())
  })

  it("falls back to look-mode when blocks cannot be added", async () => {
    render(<Harness canAddBlocks={false} />)
    stubAllAnchors()
    await waitFor(() => expect(screen.getByText("Welcome to Underleaf")).toBeInTheDocument())

    clickNext()
    await waitFor(() => expect(screen.getByText("Everything starts here")).toBeInTheDocument())
    clickNext()
    await waitFor(() => expect(screen.getByText("Add blocks from the dock")).toBeInTheDocument())

    expect(screen.getByRole("button", { name: "Next step" })).toBeEnabled()
    expect(screen.queryByText("Add a block to continue")).not.toBeInTheDocument()
  })

  it("skips steps whose anchor is missing", async () => {
    render(<Harness includeDock={false} />)
    stubAllAnchors()
    await waitFor(() => expect(screen.getByText("Welcome to Underleaf")).toBeInTheDocument())

    clickNext()
    await waitFor(() => expect(screen.getByText("Everything starts here")).toBeInTheDocument())
    clickNext()
    await waitFor(() => expect(screen.getByText("Edit & rearrange")).toBeInTheDocument())
  })

  it("blocks the compile step until a compile happens", async () => {
    render(<Harness />)
    stubAllAnchors()
    await waitFor(() => expect(screen.getByText("Welcome to Underleaf")).toBeInTheDocument())

    clickNext() // toolbar
    await waitFor(() => expect(screen.getByText("Everything starts here")).toBeInTheDocument())
    clickNext() // dock
    await waitFor(() => expect(screen.getByText("Add blocks from the dock")).toBeInTheDocument())
    addBlockAction()
    await waitFor(() => expect(screen.getByText("Edit & rearrange")).toBeInTheDocument())
    clickNext() // compile
    await waitFor(() => expect(screen.getByText("Compile to PDF")).toBeInTheDocument())

    expect(screen.getByRole("button", { name: "Next step" })).toBeDisabled()
    expect(screen.getByText("Click Compile to continue")).toBeInTheDocument()

    fireEvent.keyDown(window, { key: "ArrowRight" })
    expect(screen.getByText("Compile to PDF")).toBeInTheDocument()

    compileAction()
    await waitFor(() => expect(screen.getByText("Live PDF preview")).toBeInTheDocument())
  })

  it("blocks the agent step until a chat message is sent", async () => {
    render(<Harness />)
    stubAllAnchors()
    await waitFor(() => expect(screen.getByText("Welcome to Underleaf")).toBeInTheDocument())

    clickNext() // toolbar
    await waitFor(() => expect(screen.getByText("Everything starts here")).toBeInTheDocument())
    clickNext() // dock
    await waitFor(() => expect(screen.getByText("Add blocks from the dock")).toBeInTheDocument())
    addBlockAction()
    await waitFor(() => expect(screen.getByText("Edit & rearrange")).toBeInTheDocument())
    clickNext() // compile
    await waitFor(() => expect(screen.getByText("Compile to PDF")).toBeInTheDocument())
    compileAction()
    await waitFor(() => expect(screen.getByText("Live PDF preview")).toBeInTheDocument())
    clickNext() // agent
    await waitFor(() => expect(screen.getByText("Your AI co-writer")).toBeInTheDocument())

    expect(screen.getByRole("button", { name: "Next step" })).toBeDisabled()
    expect(screen.getByText("Send a message to continue")).toBeInTheDocument()

    sendChatAction()
    await waitFor(() => expect(screen.getByText("Command palette")).toBeInTheDocument())
  })

  it("reports the active step id so the host can reveal tab-gated UI", async () => {
    const onStepActive = vi.fn()
    render(<Harness onStepActive={onStepActive} />)
    stubAllAnchors()
    await waitFor(() => expect(screen.getByText("Welcome to Underleaf")).toBeInTheDocument())
    expect(onStepActive).toHaveBeenCalledWith("welcome")

    clickNext() // toolbar
    await waitFor(() => expect(screen.getByText("Everything starts here")).toBeInTheDocument())
    expect(onStepActive).toHaveBeenCalledWith("toolbar")

    clickNext() // dock
    await waitFor(() => expect(screen.getByText("Add blocks from the dock")).toBeInTheDocument())
    addBlockAction()
    await waitFor(() => expect(screen.getByText("Edit & rearrange")).toBeInTheDocument())
    clickNext() // compile
    await waitFor(() => expect(screen.getByText("Compile to PDF")).toBeInTheDocument())
    compileAction()
    await waitFor(() => expect(screen.getByText("Live PDF preview")).toBeInTheDocument())
    clickNext() // agent
    await waitFor(() => expect(screen.getByText("Your AI co-writer")).toBeInTheDocument())
    expect(onStepActive).toHaveBeenLastCalledWith("agent")
  })

  it("falls back to look-mode for the agent step when chat is unavailable", async () => {
    await renderAtWelcome({ canChat: false })
    await advancePastGates() // ends on the agent step

    expect(screen.getByRole("button", { name: "Next step" })).toBeEnabled()
    expect(screen.queryByText("Send a message to continue")).not.toBeInTheDocument()
  })

  it("advances the shortcuts step when the command palette shortcut is pressed", async () => {
    render(<Harness />)
    stubAllAnchors()
    await waitFor(() => expect(screen.getByText("Welcome to Underleaf")).toBeInTheDocument())

    clickNext() // toolbar
    await waitFor(() => expect(screen.getByText("Everything starts here")).toBeInTheDocument())
    clickNext() // dock
    await waitFor(() => expect(screen.getByText("Add blocks from the dock")).toBeInTheDocument())
    addBlockAction()
    await waitFor(() => expect(screen.getByText("Edit & rearrange")).toBeInTheDocument())
    clickNext() // compile
    await waitFor(() => expect(screen.getByText("Compile to PDF")).toBeInTheDocument())
    compileAction()
    await waitFor(() => expect(screen.getByText("Live PDF preview")).toBeInTheDocument())
    clickNext() // agent
    await waitFor(() => expect(screen.getByText("Your AI co-writer")).toBeInTheDocument())
    sendChatAction()
    await waitFor(() => expect(screen.getByText("Command palette")).toBeInTheDocument())

    expect(screen.getByRole("button", { name: "Next step" })).toBeDisabled()

    fireEvent.keyDown(window, { key: "ArrowRight" })
    expect(screen.getByText("Command palette")).toBeInTheDocument()

    openCommandPalette()
    await waitFor(() => expect(screen.getByText("You're all set!")).toBeInTheDocument())
  })

  it("skipping closes the tour, marks it completed, and fires analytics", async () => {
    render(<Harness />)
    stubAllAnchors()
    await waitFor(() => expect(screen.getByText("Welcome to Underleaf")).toBeInTheDocument())

    fireEvent.click(screen.getByText("Skip"))
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    expect(isTourCompleted()).toBe(true)
    expect(Analytics.tourSkipped).toHaveBeenCalledOnce()
    expect(Analytics.tourStarted).toHaveBeenCalledOnce()
  })

  it("notifies the host when the tour ends", async () => {
    const onEnd = vi.fn()
    render(<Harness onEnd={onEnd} />)
    stubAllAnchors()
    await waitFor(() => expect(screen.getByText("Welcome to Underleaf")).toBeInTheDocument())

    fireEvent.click(screen.getByText("Skip"))

    await waitFor(() => expect(onEnd).toHaveBeenCalledOnce())
  })

  it("Escape closes the tour and marks it completed", async () => {
    render(<Harness />)
    stubAllAnchors()
    await waitFor(() => expect(screen.getByText("Welcome to Underleaf")).toBeInTheDocument())

    fireEvent.keyDown(window, { key: "Escape" })
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    expect(isTourCompleted()).toBe(true)
  })

  it("completing the tour marks it completed and fires analytics", async () => {
    await reachDoneStep()

    fireEvent.click(screen.getByRole("button", { name: /^start$/i }))
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    expect(isTourCompleted()).toBe(true)
    expect(Analytics.tourCompleted).toHaveBeenCalledOnce()
  })

  it("replay tour restarts from the welcome step", async () => {
    await reachDoneStep()

    fireEvent.click(screen.getByRole("button", { name: /replay tour/i }))
    await waitFor(() => expect(screen.getByText("Welcome to Underleaf")).toBeInTheDocument())
    expect(screen.getByRole("button", { name: "Previous step" })).toBeDisabled()
  })

  it("done step lists the keyboard shortcut cheat-sheet", async () => {
    await reachDoneStep()

    // jsdom reports no macOS platform, so shortcuts render with Ctrl+.
    expect(screen.getByText("Ctrl+Shift+K")).toBeInTheDocument()
    expect(screen.getByText("Ctrl+S")).toBeInTheDocument()
    expect(screen.getByText("Ctrl+⏎")).toBeInTheDocument()
    expect(screen.getByText("Ctrl+Z")).toBeInTheDocument()
    expect(screen.getByText("Ctrl+Alt+Y")).toBeInTheDocument()
    expect(screen.getByText("Command palette")).toBeInTheDocument()
    expect(screen.getByText("Save document")).toBeInTheDocument()
    expect(screen.getByText("Undo")).toBeInTheDocument()
    expect(screen.getByText("Version history")).toBeInTheDocument()
  })

  it("ArrowRight and ArrowLeft navigate between steps", async () => {
    render(<Harness />)
    stubAllAnchors()
    await waitFor(() => expect(screen.getByText("Welcome to Underleaf")).toBeInTheDocument())

    fireEvent.keyDown(window, { key: "ArrowRight" })
    await waitFor(() => expect(screen.getByText("Everything starts here")).toBeInTheDocument())

    fireEvent.keyDown(window, { key: "ArrowLeft" })
    await waitFor(() => expect(screen.getByText("Welcome to Underleaf")).toBeInTheDocument())
  })

  it("auto-starts on the first document open", () => {
    vi.useFakeTimers()
    render(<Harness initialOpen={false} />)
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()

    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(screen.getByRole("dialog", { name: "Welcome to Underleaf" })).toBeInTheDocument()
    expect(isTourCompleted()).toBe(false)
  })

  it("does not auto-start when the tour was already completed", () => {
    markTourCompleted()
    vi.useFakeTimers()
    render(<Harness initialOpen={false} />)

    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(Analytics.tourStarted).not.toHaveBeenCalled()
  })

  it("does not auto-start for anonymous users who cannot chat", () => {
    vi.useFakeTimers()
    render(<Harness initialOpen={false} canChat={false} />)

    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(Analytics.tourStarted).not.toHaveBeenCalled()
  })

  it("does not auto-start on mobile/tablet viewports and does not mark the tour as seen", () => {
    vi.useFakeTimers()
    render(<Harness initialOpen={false} autoStart={false} />)

    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(isTourCompleted()).toBe(false)
    expect(Analytics.tourStarted).not.toHaveBeenCalled()
  })
})
