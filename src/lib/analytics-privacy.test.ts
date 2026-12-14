import { describe, expect, it } from "vitest"
import { anonymousEvent, anonymousUrl } from "./analytics-privacy"

describe("anonymous analytics", () => {
  it("drops the document from app addresses", () => {
    expect(anonymousUrl("underleaf://localhost/live/file%3A%2FUsers%2Fana%2FThesis.underleaf?print=1#x")).toBe("underleaf://localhost/live/:document")
    expect(anonymousUrl("/live/file:/home/ana/notes.underleaf")).toBe("/live/:document")
    expect(anonymousUrl("https://underleaf.xyz/write?draft=abc#top")).toBe("https://underleaf.xyz/write")
    expect(anonymousUrl("file:///Users/ana/Desktop/x.html")).toBe("file:")
  })

  it("keeps the event and its harmless properties, and drops titles, referrers and element text", () => {
    const event = anonymousEvent({
      event: "$pageview",
      properties: {
        $current_url: "underleaf://localhost/live/file:/Users/ana/Secret plan.underleaf",
        $pathname: "/live/file:/Users/ana/Secret plan.underleaf",
        $prev_pageview_pathname: "/live/file:/Users/ana/Other.underleaf",
        title: "Secret plan",
        $referrer: "https://example.com/private?token=1",
        $referring_domain: "example.com",
        $el_text: "Some text",
        $browser: "Chrome",
        surface: "app",
      },
      $set_once: { $initial_current_url: "https://underleaf.xyz/write?x=1", $initial_referrer: "https://a.b/c" },
    })
    expect(event.properties).toEqual({
      $current_url: "underleaf://localhost/live/:document",
      $pathname: "/live/:document",
      $prev_pageview_pathname: "/live/:document",
      $referring_domain: "example.com",
      $browser: "Chrome",
      surface: "app",
    })
    expect(event.$set_once).toEqual({ $initial_current_url: "https://underleaf.xyz/write" })
    expect(JSON.stringify(event)).not.toMatch(/Secret|ana|token/)
    expect(anonymousEvent(null)).toBeNull()
  })
})
