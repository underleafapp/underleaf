import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { CompileLogs } from "./compile-logs"
import { useCompileStore } from "@/lib/compile-store"
import { toast } from "sonner"

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}))

const makeDiag = (severity: string, message: string, extra: Record<string, unknown> = {}) => ({ severity: severity as "error" | "warning" | "info", message, ...extra }) as import("@/lib/typst").TypstDiagnostic

function setStoreState(overrides: Record<string, unknown> = {}) {
  useCompileStore.setState({
    pdfUrl: null,
    compileKey: 0,
    error: null,
    culprits: null,
    compileDiagnostics: [],
    compileElapsedMs: 0,
    isCompiling: false,
    isAiFixing: false,
    proposedFixes: null,
    globalFixError: null,
    ...overrides,
  })
}

describe("CompileLogs", () => {
  beforeEach(() => {
    setStoreState()
  })

  it("shows empty state when no diagnostics", () => {
    setStoreState({ compileElapsedMs: 42 })
    render(<CompileLogs />)
    expect(screen.getByText("No compilation logs")).toBeInTheDocument()
  })

  it("renders all severity types", () => {
    const diagnostics = [
      makeDiag("error", "Syntax error"),
      makeDiag("warning", "Deprecated"),
      makeDiag("info", "Note"),
    ]
    setStoreState({ compileDiagnostics: diagnostics, compileElapsedMs: 100 })
    render(<CompileLogs />)

    expect(screen.getByText("Syntax error")).toBeInTheDocument()
    expect(screen.getByText("Deprecated")).toBeInTheDocument()
    expect(screen.getByText("Note")).toBeInTheDocument()
  })

  it("handles unknown severity gracefully without crashing", () => {
    const diagnostics = [makeDiag("debug", "Some debug info")]
    setStoreState({ compileDiagnostics: diagnostics, compileElapsedMs: 100 })
    render(<CompileLogs />)
    expect(screen.getByText("Unknown")).toBeInTheDocument()
    expect(screen.getByText("Some debug info")).toBeInTheDocument()
  })

  it("renders diagnostic with range", () => {
    const diagnostics = [makeDiag("error", "Error", { range: "line 5" })]
    setStoreState({ compileDiagnostics: diagnostics, compileElapsedMs: 100 })
    render(<CompileLogs />)
    expect(screen.getByText("line 5")).toBeInTheDocument()
  })

  it("renders diagnostic with package info", () => {
    const diagnostics = [makeDiag("error", "Error", { package: "@preview/example" })]
    setStoreState({ compileDiagnostics: diagnostics, compileElapsedMs: 100 })
    render(<CompileLogs />)
    expect(screen.getByText("[@preview/example]")).toBeInTheDocument()
  })

  it("shows count badges for each severity", () => {
    const diagnostics = [
      makeDiag("error", "E1"),
      makeDiag("error", "E2"),
      makeDiag("warning", "W1"),
      makeDiag("info", "I1"),
    ]
    setStoreState({ compileDiagnostics: diagnostics, compileElapsedMs: 100 })
    render(<CompileLogs />)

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
    setStoreState({ compileDiagnostics: diagnostics, compileElapsedMs: 100 })
    render(<CompileLogs />)

    expect(screen.getByText("Error only")).toBeInTheDocument()
    expect(screen.getByText("Warning only")).toBeInTheDocument()

    const errorBtn = screen.getAllByRole("button", { name: /^Error\b/ })[0]
    await user.click(errorBtn)

    expect(screen.getByText("Error only")).toBeInTheDocument()
    expect(screen.queryByText("Warning only")).not.toBeInTheDocument()
  })

  it("renders line and column positions from the range", () => {
    setStoreState({ compileDiagnostics: [makeDiag("error", "Unexpected token", { range: "12:3-12:9" })], compileElapsedMs: 100 })
    render(<CompileLogs />)
    expect(screen.getByText("12:3-12:9")).toBeInTheDocument()
  })

  it("does not render a package tag when the package is 'none'", () => {
    setStoreState({ compileDiagnostics: [makeDiag("error", "E", { package: "none" })], compileElapsedMs: 100 })
    render(<CompileLogs />)
    expect(screen.queryByText("[none]")).not.toBeInTheDocument()
  })

  it("renders multiple diagnostics in order", () => {
    const diagnostics = [
      makeDiag("error", "First error"),
      makeDiag("warning", "Second warning"),
      makeDiag("info", "Third info"),
    ]
    setStoreState({ compileDiagnostics: diagnostics, compileElapsedMs: 100 })
    render(<CompileLogs />)

    const first = screen.getByText("First error")
    const second = screen.getByText("Second warning")
    const third = screen.getByText("Third info")

    expect(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(second.compareDocumentPosition(third) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getAllByText("Error").length).toBeGreaterThanOrEqual(1)
  })

  it("copies formatted logs to the clipboard", async () => {
    const user = userEvent.setup()
    const writeTextSpy = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined)
    const diagnostics = [
      makeDiag("error", "Syntax error", { range: "line 5", package: "@preview/example" }),
      makeDiag("warning", "Deprecated"),
    ]
    setStoreState({ compileDiagnostics: diagnostics, compileElapsedMs: 100 })
    render(<CompileLogs />)

    await user.click(screen.getByTitle("Copy all logs"))

    expect(writeTextSpy).toHaveBeenCalledWith(
      "[ERROR] Syntax error (line 5) [@preview/example]\n[WARNING] Deprecated",
    )
    expect(toast.success).toHaveBeenCalledWith("Copied compilation logs")
  })

  it("truncates long messages and expands them on click", async () => {
    const user = userEvent.setup()
    const long = "x".repeat(150)
    setStoreState({ compileDiagnostics: [makeDiag("error", long)], compileElapsedMs: 100 })
    render(<CompileLogs />)

    expect(screen.getByText("x".repeat(120) + "...")).toBeInTheDocument()
    expect(screen.queryByText(long)).not.toBeInTheDocument()

    await user.click(screen.getByText("x".repeat(120) + "..."))
    expect(screen.getByText(long)).toBeInTheDocument()
  })

  it("shows an error toast when copying logs fails", async () => {
    const user = userEvent.setup()
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"))
    setStoreState({ compileDiagnostics: [makeDiag("error", "Syntax error")], compileElapsedMs: 100 })
    render(<CompileLogs />)

    await user.click(screen.getByTitle("Copy all logs"))

    expect(toast.error).toHaveBeenCalledWith("Failed to copy logs")
  })

  it("shows all diagnostics again after switching back to All", async () => {
    const user = userEvent.setup()
    const diagnostics = [
      makeDiag("error", "Error only"),
      makeDiag("warning", "Warning only"),
    ]
    setStoreState({ compileDiagnostics: diagnostics, compileElapsedMs: 100 })
    render(<CompileLogs />)

    await user.click(screen.getAllByRole("button", { name: /^Error\b/ })[0])
    expect(screen.queryByText("Warning only")).not.toBeInTheDocument()

    await user.click(screen.getAllByRole("button", { name: /^All\b/ })[0])
    expect(screen.getByText("Error only")).toBeInTheDocument()
    expect(screen.getByText("Warning only")).toBeInTheDocument()
  })
})
