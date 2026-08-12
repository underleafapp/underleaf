import { describe, it, expect, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { DownloadDialog } from "./download-dialog"

const baseProps = {
  open: true,
  onOpenChange: vi.fn(),
  compressionEnabled: false,
  compressionLevel: 70,
  onCompressionChange: vi.fn(),
  onDownload: vi.fn(),
  disabled: false,
}

describe("DownloadDialog", () => {
  it("renders the title and description", () => {
    render(<DownloadDialog {...baseProps} />)
    expect(screen.getByText("Download PDF")).toBeInTheDocument()
    expect(screen.getByText(/adjust image compression/i)).toBeInTheDocument()
  })

  it("toggles compression", async () => {
    const user = userEvent.setup()
    const onCompressionChange = vi.fn()
    render(<DownloadDialog {...baseProps} onCompressionChange={onCompressionChange} />)
    await user.click(screen.getByRole("switch"))
    expect(onCompressionChange).toHaveBeenCalledWith(true, 70)
  })

  it("shows the quality slider only when compression is enabled", () => {
    const { rerender } = render(<DownloadDialog {...baseProps} />)
    expect(screen.queryByRole("slider")).not.toBeInTheDocument()
    rerender(<DownloadDialog {...baseProps} compressionEnabled />)
    expect(screen.getByRole("slider")).toBeInTheDocument()
    expect(screen.getByText("70")).toBeInTheDocument()
  })

  it("updates the compression level via the slider", () => {
    const onCompressionChange = vi.fn()
    render(<DownloadDialog {...baseProps} compressionEnabled onCompressionChange={onCompressionChange} />)
    const slider = screen.getByRole("slider")
    fireEvent.change(slider, { target: { value: "85" } })
    expect(onCompressionChange).toHaveBeenCalledWith(true, 85)
  })

  it("downloads and closes when the download button is clicked", async () => {
    const user = userEvent.setup()
    const onDownload = vi.fn()
    const onOpenChange = vi.fn()
    render(<DownloadDialog {...baseProps} onDownload={onDownload} onOpenChange={onOpenChange} />)
    await user.click(screen.getByRole("button", { name: /download/i }))
    expect(onDownload).toHaveBeenCalledTimes(1)
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it("does not download when disabled", async () => {
    const user = userEvent.setup()
    const onDownload = vi.fn()
    render(<DownloadDialog {...baseProps} disabled onDownload={onDownload} />)
    const downloadBtn = screen.getByRole("button", { name: /download/i })
    expect(downloadBtn).toBeDisabled()
    await user.click(downloadBtn)
    expect(onDownload).not.toHaveBeenCalled()
  })

  it("closes via the cancel button", async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    render(<DownloadDialog {...baseProps} onOpenChange={onOpenChange} />)
    await user.click(screen.getByRole("button", { name: /cancel/i }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})