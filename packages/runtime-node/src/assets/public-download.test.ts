import { describe, expect, it } from "vitest"
import { isPrivateAddress } from "./public-download"

describe("public image address policy", () => {
  it.each([
    "::",
    "::1",
    "::ffff:192.168.1.10",
    "fc00::1",
    "fd12:3456::1",
    "fe80::1",
    "fec0::1",
    "ff02::1",
    "2001:0db8::1",
    "2001:1ff::1",
    "2002:c0a8:0101::1",
    "3fff::1",
    "invalid-address",
  ])("rejects non-public or reserved address %s", address => {
    expect(isPrivateAddress(address)).toBe(true)
  })

  it.each([
    "8.8.8.8",
    "1.1.1.1",
    "2001:4860:4860::8888",
    "2606:4700:4700::1111",
  ])("allows public address %s", address => {
    expect(isPrivateAddress(address)).toBe(false)
  })
})
