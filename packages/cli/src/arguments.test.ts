import { describe, expect, it } from "vitest"
import { parseArguments } from "./arguments"

describe("CLI command grammar", () => {
  it("rejects misspelled retry and mutation flags before dispatch", () => {
    expect(() => parseArguments([
      "document", "apply", "--target", "file:/tmp/draft.underleaf",
      "--file-digest", `sha256:${"a".repeat(64)}`,
      "--operationid", "operation-1", "--operations", "operations.json",
    ])).toThrow("Option '--operationid' is not supported by 'document apply'.")
  })

  it("rejects options that belong to a different command", () => {
    expect(() => parseArguments(["documents", "list", "--profile", "default", "--no-launch"]))
      .toThrow("Option '--no-launch' is not supported by 'documents list'.")
  })

  it("rejects unexpected positional values instead of silently ignoring them", () => {
    expect(() => parseArguments(["documents", "list", "default", "--root", "/tmp/project"]))
      .toThrow("Unexpected positional argument 'default' for 'documents list'.")
  })

  it("validates boolean option values at the parsing boundary", () => {
    expect(() => parseArguments(["documents", "list", "--root", "/tmp", "--include-trashed=yes"]))
      .toThrow("Option '--include-trashed' must be true or false.")
  })

  it("accepts documented global and command-specific options and aliases", () => {
    expect(parseArguments([
      "document", "apply", "--target", "file:/tmp/draft.underleaf",
      "--file-digest", `sha256:${"a".repeat(64)}`,
      "--operation-id", "operation-1", "--operations", "operations.json", "--root", "/tmp", "--json",
    ]).flags.get("operation-id")).toBe("operation-1")
    expect(parseArguments(["pull", "--cloud-target", "cloud:default/doc", "--out", "draft.underleaf", "--overwrite"]).command)
      .toEqual(["pull"])
  })
})
