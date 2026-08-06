import { describe, it, expect } from "vitest"
import { decodePtyOutput } from "./pty-codec"

function encodeLikeMain(data: string): string {
  return Buffer.from(data, "utf8").toString("base64")
}

describe("decodePtyOutput", () => {
  it("roundtrips ASCII output exactly as the main process encodes it", () => {
    const payload = encodeLikeMain("hello world\n$ ")
    const bytes = decodePtyOutput(payload)
    expect(Buffer.from(bytes).toString("utf8")).toBe("hello world\n$ ")
  })

  it("roundtrips multi-byte UTF-8 output", () => {
    const payload = encodeLikeMain("héllo wörld\n")
    const bytes = decodePtyOutput(payload)
    expect(Buffer.from(bytes).toString("utf8")).toBe("héllo wörld\n")
  })

  it("returns the raw bytes so xterm can reassemble split multibyte sequences", () => {
    const full = "€"
    const first = encodeLikeMain(full.slice(0, 1))
    const second = encodeLikeMain(full.slice(1))
    const joined = Buffer.concat([Buffer.from(decodePtyOutput(first)), Buffer.from(decodePtyOutput(second))])
    expect(joined.toString("utf8")).toBe("€")
  })

  it("decodes an empty payload to an empty buffer", () => {
    expect(decodePtyOutput("")).toEqual(new Uint8Array(0))
  })

  it("produces byte values matching the buffer contents", () => {
    const payload = encodeLikeMain("\x1b[31mred\x1b[0m")
    expect(decodePtyOutput(payload)).toEqual(new Uint8Array(Buffer.from("\x1b[31mred\x1b[0m")))
  })
})
