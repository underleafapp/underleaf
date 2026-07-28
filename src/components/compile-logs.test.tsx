import { describe, it, expect, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { CompileLogs } from "./compile-logs"

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}))

const makeDiag = (severity: string, message: string, extra: Record<string, unknown> = {}) => ({ severity: severity as "error" | "warning" | "info", message, ...extra }) as import("@/lib/typst").TypstDiagnostic

describe("CompileLogs", () => {
  it("shows empty state when no diagnostics", () => {
    render(<CompileLogs diagnostics={[]} elapsedMs={42} />)
    expect(screen.getByText("No compilation logs")).toBeInTheDocument()
  })

  it("renders all severity types", () => {
    const diagnostics = [
      makeDiag("error", "Syntax error"),
      makeDiag("warning", "Deprecated"),
      makeDiag("info", "Note"),
    ]
    render(<CompileLogs diagnostics={diagnostics} elapsedMs={100} />)

    expect(screen.getByText("Syntax error")).toBeInTheDocument()
    expect(screen.getByText("Deprecated")).toBeInTheDocument()
    expect(screen.getByText("Note")).toBeInTheDocument()
  })

  it("handles unknown severity gracefully without crashing", () => {
    const diagnostics = [makeDiag("debug", "Some debug info")]
    render(<CompileLogs diagnostics={diagnostics} elapsedMs={100} />)
    expect(screen.getByText("Unknown")).toBeInTheDocument()
    expect(screen.getByText("Some debug info")).toBeInTheDocument()
  })

  it("renders diagnostic with range", () => {
    const diagnostics = [makeDiag("error", "Error", { range: "line 5" })]
    render(<CompileLogs diagnostics={diagnostics} elapsedMs={100} />)
    expect(screen.getByText("line 5")).toBeInTheDocument()
  })

  it("renders diagnostic with package info", () => {
    const diagnostics = [makeDiag("error", "Error", { package: "@preview/example" })]
    render(<CompileLogs diagnostics={diagnostics} elapsedMs={100} />)
    expect(screen.getByText("[@preview/example]")).toBeInTheDocument()
  })

  it("shows count badges for each severity", () => {
    const diagnostics = [
      makeDiag("error", "E1"),
      makeDiag("error", "E2"),
      makeDiag("warning", "W1"),
      makeDiag("info", "I1"),
    ]
    render(<CompileLogs diagnostics={diagnostics} elapsedMs={100} />)

    expect(screen.getAllByText("Error").length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText("Warning").length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText("Info").length).toBeGreaterThanOrEqual(1)
  })

  it("filters diagnostics by severity when tab clicked", async () => {
    const user = userEvent.setup()
    const diagnostics = [
      makeDiag("error", "Error only"),
      makeDiag("warning", "Warning only"),
    ]
    render(<CompileLogs diagnostics={diagnostics} elapsedMs={100} />)

    expect(screen.getByText("Error only")).toBeInTheDocument()
    expect(screen.getByText("Warning only")).toBeInTheDocument()

    const errorBtn = screen.getAllByRole("button", { name: /^Error\b/ })[0]
    await user.click(errorBtn)

    expect(screen.getByText("Error only")).toBeInTheDocument()
    expect(screen.queryByText("Warning only")).not.toBeInTheDocument()
  })
})