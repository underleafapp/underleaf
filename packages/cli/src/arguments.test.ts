import { homedir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { hasHelpOption, parseArguments, requestsJson } from "./arguments"

describe("CLI command grammar", () => {
  it("rejects misspelled retry and mutation flags before dispatch", () => {
    expect(() => parseArguments([
      "document", "apply", "--target", "file:/tmp/draft.underleaf",
      "--file-digest", `sha256:${"a".repeat(64)}`,
      "--operationid", "operation-1", "--operations", "operations.json",
    ])).toThrow("Option '--operationid' is not supported by 'document apply'.")
  })

  it("accepts the document write and compact read grammar", () => {
    const write = parseArguments(["document", "write", "--target", "file:/tmp/draft.underleaf", "--markdown", "s.md", "--after", "a", "--file-digest", "a".repeat(64), "--operation-id", "op-1"])
    expect(write.command).toEqual(["document", "write"])
    expect(parseArguments(["document", "read", "--target", "file:/tmp/draft.underleaf", "--format", "compact"]).flags.get("format")).toBe("compact")
    expect(() => parseArguments(["document", "write", "--operations", "x.json"])).toThrow("Option '--operations' is not supported by 'document write'.")
  })

  it("accepts the bibliography import grammar with revision requirements", () => {
    const parsed = parseArguments(["bibliography", "import", "--target", "file:/tmp/draft.underleaf", "--bibtex", "refs.bib", "--on-conflict", "replace", "--file-digest", "a".repeat(64), "--operation-id", "op-1"])
    expect(parsed.command).toEqual(["bibliography", "import"])
    expect(parsed.flags.get("on-conflict")).toBe("replace")
    expect(() => parseArguments(["bibliography", "import", "--variables", "x.json"])).toThrow("Option '--variables' is not supported by 'bibliography import'.")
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

  it("accepts explicit boolean literals as separate arguments", () => {
    const parsed = parseArguments(["documents", "list", "--include-trashed", "false", "--json", "true", "--root", "/tmp"])
    expect(parsed.flags.get("include-trashed")).toBe("false")
    expect(parsed.flags.get("json")).toBe("true")
  })

  it("recognizes help and JSON mode only as options", () => {
    expect(hasHelpOption(["documents", "create", "--title", "--help"])).toBe(false)
    expect(hasHelpOption(["documents", "--", "--help"])).toBe(false)
    expect(hasHelpOption(["documents", "create", "--title", "Report", "--help"])).toBe(true)
    expect(requestsJson(["documents", "create", "--json=true"])).toBe(true)
    expect(requestsJson(["document", "apply", "--help", "--json=true"])).toBe(true)
    expect(requestsJson(["documents", "--", "--json"])).toBe(false)
    expect(requestsJson(["documents", "--json", "false"])).toBe(false)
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

  it("expands a quoted or inline ~ in --root", () => {
    expect(parseArguments(["documents", "list", "--root", "~/Documents"]).flags.get("root")).toBe(join(homedir(), "Documents"))
    expect(parseArguments(["documents", "list", "--root=~"]).flags.get("root")).toBe(homedir())
    expect(parseArguments(["documents", "list", "--root", "./~notes"]).flags.get("root")).toBe("./~notes")
  })
})
