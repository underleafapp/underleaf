import { describe, expect, it } from "vitest"
import {
  chooseDocumentPath,
  documentFilename,
  snapshotSidecarPath,
} from "./electron-document-path"

describe("Electron document path policy", () => {
  it("sanitizes unsafe titles and guarantees the extension", () => {
    expect(documentFilename(" Q4 / Results?.underleaf ")).toBe("Q4 _ Results_.underleaf")
    expect(documentFilename("...")).toBe("Untitled.underleaf")
  })

  it("chooses the first available numbered path case-insensitively", () => {
    expect(chooseDocumentPath(
      "/Documents/Underleaf/",
      "Report",
      [
        "/Documents/Underleaf/Report.underleaf",
        "/Documents/Underleaf/Report (2).underleaf",
      ],
    )).toBe("/Documents/Underleaf/Report (3).underleaf")
  })

  it("keeps version history beside the primary file", () => {
    expect(snapshotSidecarPath("/Documents/Underleaf/report.underleaf"))
      .toBe("/Documents/Underleaf/report.underleaf.versions")
  })
})

