import { describe, it, expect, vi } from "vitest"

vi.mock("react-pdf", () => ({
  pdfjs: { GlobalWorkerOptions: { workerSrc: "" } },
}))

import { ensurePdfjsWorker } from "./pdfjs-setup"
import { pdfjs } from "react-pdf"

describe("ensurePdfjsWorker", () => {
  it("sets the pdf.js worker source to the bundled worker", () => {
    ensurePdfjsWorker()
    expect(pdfjs.GlobalWorkerOptions.workerSrc).toBe("/pdf.worker.min.mjs")
  })
})
