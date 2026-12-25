import { describe, expect, it } from "vitest"
import { canonicalJson } from "./digest"

describe("canonical document digests", () => {
  it("follows JSON omission and array-null semantics while sorting object keys", () => {
    expect(canonicalJson({ z: undefined, b: [undefined, , 3], a: 1 })).toBe('{"a":1,"b":[null,null,3]}')
    expect(() => canonicalJson(undefined)).toThrow("undefined top-level")
    const cycle: { child?: unknown } = {}
    cycle.child = cycle
    expect(() => canonicalJson(cycle)).toThrow("cyclic")
    expect(() => canonicalJson(1n)).toThrow("bigint")
  })
})
