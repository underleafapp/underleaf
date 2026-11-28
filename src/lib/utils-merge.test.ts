import { describe, expect, it } from "vitest"
import { cn } from "./utils"

describe("cn with design-system utilities", () => {
  it("keeps custom type sizes next to text colors", () => {
    expect(cn("text-ui", "text-muted-foreground")).toBe("text-ui text-muted-foreground")
    expect(cn("text-2xs text-ink-faint")).toBe("text-2xs text-ink-faint")
  })

  it("still lets a later size override an earlier one", () => {
    expect(cn("text-ui", "text-sm")).toBe("text-sm")
    expect(cn("font-sans", "font-title")).toBe("font-title")
  })
})
