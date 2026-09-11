import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { createMediaNodeAdapter, MediaNodeShell } from "./media-node-shell"

describe("media node shell", () => {
  it("keeps caption rendering outside format-specific media content", () => {
    render(
      <MediaNodeShell caption={<figcaption>Figure one</figcaption>}>
        <img alt="Preview" src="/preview.png" />
      </MediaNodeShell>
    )

    expect(screen.getByText("Figure one").closest("figure")).toBeTruthy()
    expect(screen.getByRole("img", { name: "Preview" })).toBeInTheDocument()
  })

  it("provides typed URL and caption adaptation for node variants", () => {
    const adapt = createMediaNodeAdapter<{ url?: unknown; caption?: unknown }>()

    expect(adapt({ url: "https://cdn.example.test/file", caption: [{ text: "File" }] })).toEqual({
      url: "https://cdn.example.test/file",
      caption: "File",
    })
    expect(adapt({ url: "javascript:alert(1)", caption: "Unsafe" }).url).toBeUndefined()
  })
})
