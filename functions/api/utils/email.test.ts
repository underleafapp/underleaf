// @vitest-environment node
import { describe, it, expect, vi, afterEach } from "vitest"
import { sendWelcomeEmail } from "./email"

describe("sendWelcomeEmail", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("calls Resend API with correct payload", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, text: vi.fn() })
    vi.stubGlobal("fetch", fetchMock)

    await sendWelcomeEmail("re_abc123", "user@example.com", "Alice", "https://underleaf.xyz")

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, opts] = fetchMock.mock.calls[0]
    expect(url).toBe("https://api.resend.com/emails")
    expect(opts.method).toBe("POST")
    expect(opts.headers.Authorization).toBe("Bearer re_abc123")
    expect(opts.headers["Content-Type"]).toBe("application/json")

    const body = JSON.parse(opts.body)
    expect(body.from).toBe("Underleaf <invites@underleaf.xyz>")
    expect(body.to).toBe("user@example.com")
    expect(body.subject).toBe("You're in! Welcome to Underleaf")
    expect(body.html).toContain("Hey Alice,")
    expect(body.html).toContain("https://underleaf.xyz/home")
    expect(body.html).toContain("underleaf-icon.png")
  })

  it("uses generic greeting when name is null", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, text: vi.fn() })
    vi.stubGlobal("fetch", fetchMock)

    await sendWelcomeEmail("re_abc123", "user@example.com", null, "https://underleaf.xyz")

    const body = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(body.html).toContain("Hey there,")
    expect(body.html).not.toContain("Hey null")
  })

  it("uses fallback frontend URL when not provided", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, text: vi.fn() })
    vi.stubGlobal("fetch", fetchMock)

    await sendWelcomeEmail("re_abc123", "user@example.com", null, "http://localhost:5173")

    const body = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(body.html).toContain("http://localhost:5173/home")
    expect(body.html).toContain("http://localhost:5173/underleaf-icon.png")
  })

  it("throws on Resend API error", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 422,
      text: vi.fn().mockResolvedValue("Missing 'to'"),
    })
    vi.stubGlobal("fetch", fetchMock)

    await expect(
      sendWelcomeEmail("re_abc123", "bad", null, "https://underleaf.xyz"),
    ).rejects.toThrow("Resend error 422: Missing 'to'")
  })

  it("throws on network failure", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error("Network error"))
    vi.stubGlobal("fetch", fetchMock)

    await expect(
      sendWelcomeEmail("re_abc123", "user@example.com", null, "https://underleaf.xyz"),
    ).rejects.toThrow("Network error")
  })
})
