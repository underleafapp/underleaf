import { describe, expect, it } from "vitest"
import { exportDiagnostics } from "./diagnostics"

describe("export diagnostics", () => {
  it("groups DOCX losses by representation without reporting native HTML output as lossy", () => {
    const content = [
      { type: "equation", children: [{ text: "" }] },
      { type: "p", children: [{ type: "inline_equation", children: [{ text: "" }] }] },
      { type: "video", url: "https://example.test/movie.mp4", children: [{ text: "" }] },
      { type: "audio", url: "https://example.test/voice.mp3", children: [{ text: "" }] },
      { type: "media_embed", url: "https://example.test/media", children: [{ text: "" }] },
      { type: "drawing", children: [{ text: "" }] },
      { type: "mermaid", children: [{ text: "" }] },
      { id: "animated-image", type: "img", children: [{ text: "" }] },
    ]

    expect(exportDiagnostics(content, "html", [{ nodeId: "animated-image", mimeType: "image/gif" }])).toEqual([])
    expect(exportDiagnostics(content, "docx", [{ nodeId: "animated-image", mimeType: "image/gif" }])).toEqual([
      { code: "docx-equation-as-text", severity: "info", message: "2 items: equation is preserved as LaTeX text rather than a native Word equation." },
      { code: "docx-media-as-link", severity: "info", message: "3 items: media playback is represented by its source link in Word." },
      { code: "docx-drawing-rasterized", severity: "info", message: "1 item: drawing is embedded as a static image in Word; editable strokes are not retained." },
      { code: "docx-diagram-rasterized", severity: "info", message: "1 item: diagram is embedded as a static image in Word; its source is included as text." },
      { code: "docx-animation-flattened", severity: "info", message: "1 item: animated GIF is flattened to a still image in Word." },
    ])
  })

  it("walks nested content iteratively and keeps diagnostic output bounded by distinct losses", () => {
    const content = Array.from({ length: 5_000 }, () => ({ type: "equation", children: [{ text: "" }] }))
    expect(exportDiagnostics(content, "docx")).toEqual([
      { code: "docx-equation-as-text", severity: "info", message: "5000 items: equation is preserved as LaTeX text rather than a native Word equation." },
    ])
  })
})
