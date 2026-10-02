import { afterEach, describe, expect, it } from "vitest"

import { mediaCaptionText, safeMediaUrl } from "./media-policy"
import { mediaCaptionText as legacyMediaCaptionText } from "@/components/ui/media-caption-text"

describe("media policy", () => {
  const originalDesktop = window.underleafDesktop
  afterEach(() => {
    if (originalDesktop === undefined) delete window.underleafDesktop
    else window.underleafDesktop = originalDesktop
  })

  it("resolves persisted upload paths against the API origin for desktop images", () => {
    window.underleafDesktop = {} as NonNullable<Window['underleafDesktop']>
    expect(safeMediaUrl('/api/uploads/photo')).toBe('https://underleaf.xyz/api/uploads/photo')
    expect(safeMediaUrl('/api/uploads/../private')).toBeUndefined()
    expect(safeMediaUrl('/api/uploads/photo', 'embed')).toBeUndefined()
    expect(safeMediaUrl('/assets/photo.png')).toBe('/assets/photo.png')
  })
  it.each([
    ["https://cdn.example.test/image.png", "https://cdn.example.test/image.png"],
    ["/uploads/image.png", "/uploads/image.png"],
    ["uploads/image.png?v=2#preview", "uploads/image.png?v=2#preview"],
    ["uploads/image%20copy.png", "uploads/image%20copy.png"],
    ["./assets/image.png?sig=a%2Fb", "./assets/image.png?sig=a%2Fb"],
  ])("allows safe asset URL %s", (value, expected) => {
    expect(safeMediaUrl(value)).toBe(expected)
  })

  it.each([
    "javascript:alert(1)",
    "//attacker.example/image.png",
    "\\\\attacker.example\\image.png",
    "uploads/../private.png",
    "uploads/%2e%2e/private.png",
    "uploads/%252e%252e/private.png",
    "uploads/%5c%5cattacker.example/image.png",
  ])("rejects unsafe relative asset URL %s", (value) => {
    expect(safeMediaUrl(value)).toBeUndefined()
  })

  it("restricts embeds to HTTP(S)", () => {
    expect(safeMediaUrl("https://video.example.test/embed/1", "embed")).toBe(
      "https://video.example.test/embed/1"
    )
    expect(safeMediaUrl("blob:https://video.example.test/1", "embed")).toBeUndefined()
    expect(safeMediaUrl("/embed/1", "embed")).toBeUndefined()
  })

  it("normalizes legacy string and Plate-fragment captions through one policy", () => {
    expect(legacyMediaCaptionText).toBe(mediaCaptionText)
    expect(mediaCaptionText(" Legacy caption ")).toBe(" Legacy caption ")
    expect(mediaCaptionText([{ text: "Figure " }, { text: "one" }])).toBe("Figure one")
    expect(mediaCaptionText(null)).toBe("")
  })
})
