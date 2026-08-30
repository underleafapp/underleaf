import { describe, it, expect, afterAll } from "vitest"
import { mkdtempSync, readFileSync, rmSync, existsSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { sanitizeFileName, shellEscape, splitCommandArgs, formatRunCommand } from "./runner.ts"
import { LANGUAGE_RUNNERS, getRunner } from "../src/lib/code-runners.ts"

const tempDirs: string[] = []

afterAll(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true })
  }
})

function makeTempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "runner-test-"))
  tempDirs.push(dir)
  return dir
}

describe("sanitizeFileName", () => {
  it("strips dangerous characters", () => {
    const input = "a/b\\c:d*e?f\"g<h>i|j"
    const sanitized = sanitizeFileName(input)
    expect(sanitized).not.toMatch(/[\/\\:*?"<>|]/)
    expect(sanitized).toBe("a_b_c_d_e_f_g_h_i_j")
  })

  it("strips spaces and other non-alphanumeric chars", () => {
    expect(sanitizeFileName("my block!")).toBe("my_block_")
  })

  it("keeps alphanumerics, dots, dashes and underscores", () => {
    expect(sanitizeFileName("main-1.2_test")).toBe("main-1.2_test")
  })

  it("replaces unicode characters (per UTF-16 code unit) with underscores", () => {
    expect(sanitizeFileName("héllo")).toBe("h_llo")
    expect(sanitizeFileName("emoji😀")).toBe("emoji__")
  })

  it("returns 'block' for empty input", () => {
    expect(sanitizeFileName("")).toBe("block")
  })

  it("neutralizes traversal-only ids", () => {
    expect(sanitizeFileName(".")).toBe("block")
    expect(sanitizeFileName("..")).toBe("block")
  })

  it("keeps underscore results that are not traversal", () => {
    expect(sanitizeFileName("///")).toBe("___")
    expect(sanitizeFileName("...")).toBe("...")
  })
})

describe("shellEscape", () => {
  it("wraps plain args in single quotes", () => {
    expect(shellEscape("abc")).toBe("'abc'")
    expect(shellEscape("hello world")).toBe("'hello world'")
  })

  it("escapes embedded single quotes", () => {
    expect(shellEscape("it's")).toBe("'it'\\''s'")
    expect(shellEscape("a'b'c")).toBe("'a'\\''b'\\''c'")
  })

  it("escapes an arg consisting only of a single quote", () => {
    expect(shellEscape("'")).toBe("''\\'''")
  })

  it("returns '' for an empty arg", () => {
    expect(shellEscape("")).toBe("''")
  })

  it("preserves other characters as-is", () => {
    expect(shellEscape('a"b$c\\d`e')).toBe("'a\"b$c\\d`e'")
    expect(shellEscape("a\nb")).toBe("'a\nb'")
  })
})

describe("splitCommandArgs", () => {
  it("splits flags and preserves quoted whitespace", () => {
    expect(splitCommandArgs('--input "hello world" --verbose')).toEqual([
      "--input", "hello world", "--verbose",
    ])
  })

  it("preserves shell metacharacters as literal argument data", () => {
    expect(splitCommandArgs("$(id) 'a;b' \\$HOME")).toEqual(["$(id)", "a;b", "$HOME"])
  })

  it("supports empty quoted arguments and rejects unterminated syntax", () => {
    expect(splitCommandArgs("'' \"\" x")).toEqual(["", "", "x"])
    expect(() => splitCommandArgs("'unfinished")).toThrow("Unterminated quote")
    expect(() => splitCommandArgs("unfinished\\")).toThrow("Unterminated escape")
  })
})

describe("formatRunCommand", () => {
  it("writes the code file at ${blockDir}/<fileName>.<ext> with the exact code", () => {
    const dir = makeTempDir()
    const code = "print('hello')"
    const { filePath } = formatRunCommand("python", code, "", dir, "results")

    expect(filePath).toBe(path.join(dir, "results.py"))
    expect(existsSync(filePath)).toBe(true)
    expect(readFileSync(filePath, "utf8")).toBe(code)
  })

  it("defaults the file name to source when none is given", () => {
    const dir = makeTempDir()
    const { filePath } = formatRunCommand("python", "print(1)", "", dir)
    expect(filePath).toBe(path.join(dir, "source.py"))
  })

  it("writes a correct file for every supported language in code-runners", () => {
    const code = "x = 1\n"
    for (const [language, runner] of Object.entries(LANGUAGE_RUNNERS)) {
      if (!runner) continue
      const dir = makeTempDir()
      const { filePath } = formatRunCommand(language, code, "", dir, "blk")
      expect(filePath).toBe(path.join(dir, `blk${runner.extension}`))
      expect(existsSync(filePath)).toBe(true)
      expect(readFileSync(filePath, "utf8")).toBe(code)
    }
  })

  it("builds a short relative command for each supported language", () => {
    for (const [language, runner] of Object.entries(LANGUAGE_RUNNERS)) {
      if (!runner) continue
      const dir = makeTempDir()
      const { command } = formatRunCommand(language, "print(1)", "", dir, "blk")
      expect(command).not.toContain(dir)
      if (runner.compile) {
        expect(command).toContain(`./blk`)
        expect(command).toContain("&&")
      } else {
        expect(command).toContain(`blk${runner.extension}`)
      }
      expect(command.trim().endsWith("{args}")).toBe(false)
    }
  })

  it("parses and independently escapes command arguments", () => {
    const dir = makeTempDir()
    const { command } = formatRunCommand("python", "print(1)", "--message 'hello world'", dir, "blk")
    expect(command).toBe("python3 'blk.py' '--message' 'hello world'")
  })

  it("escapes single quotes inside args", () => {
    const dir = makeTempDir()
    const { command } = formatRunCommand("python", "print(1)", "it\\'s", dir, "blk")
    expect(command).toBe("python3 'blk.py' 'it'\\''s'")
  })

  it("rejects malformed argument quoting before starting a process", () => {
    const dir = makeTempDir()
    expect(() => formatRunCommand("python", "print(1)", "'oops", dir, "blk")).toThrow("Unterminated quote")
  })

  it("leaves the command un-args-suffixed when args are empty or whitespace", () => {
    const dir = makeTempDir()
    expect(formatRunCommand("python", "print(1)", "", dir, "blk").command).toBe("python3 'blk.py'")
    expect(formatRunCommand("python", "print(1)", "   ", dir, "blk").command).toBe("python3 'blk.py'")
  })

  it("chains compile + run with && for compiled languages", () => {
    const dir = makeTempDir()
    const { command } = formatRunCommand("cpp", "int main(){}", "run me", dir, "blk")
    expect(command).toBe("g++ -o './blk' 'blk.cpp' && './blk' 'run' 'me'")
  })

  it("escapes the file name into the command", () => {
    const dir = makeTempDir()
    const { command } = formatRunCommand("bash", "echo hi", "", dir, "my blocks")
    expect(command).toBe("bash 'my blocks.sh'")
  })

  it("escapes single quotes, dollar signs, and backticks in the file name", () => {
    const dir = makeTempDir()
    const name = `quo'te $HOME \`whoami\``
    const { command } = formatRunCommand("bash", "echo hi", "", dir, name)
    expect(command).toBe(`bash ${shellEscape(`${name}.sh`)}`)
    expect(command).toContain("\\'")
  })

  it("writes code verbatim into the file even with shell metacharacters", () => {
    const dir = makeTempDir()
    const code = 'echo "$HOME"; `rm -rf /`; $(id)'
    const { filePath, command } = formatRunCommand("bash", code, "", dir, "blk")
    expect(readFileSync(filePath, "utf8")).toBe(code)
    expect(command).not.toContain("rm -rf")
  })

  it("propagates fs errors when the block dir is an existing file", () => {
    const base = makeTempDir()
    const fileLikeDir = path.join(base, "blocked")
    writeFileSync(fileLikeDir, "x")
    expect(() => formatRunCommand("python", "print(1)", "", fileLikeDir)).toThrow()
  })

  it("escapes newlines and single quotes inside args", () => {
    const dir = makeTempDir()
    const { command } = formatRunCommand("python", "print(1)", "line1\nline2 'x'", dir, "blk")
    expect(command).toContain("python3 'blk.py' 'line1' 'line2' 'x'")
  })

  it("throws for unsupported languages", () => {
    const dir = makeTempDir()
    expect(() => formatRunCommand("css", "code", "", dir)).toThrow("Unsupported language: css")
    expect(() => formatRunCommand("brainfuck", "code", "", dir)).toThrow("Unsupported language: brainfuck")
    expect(() => formatRunCommand("Python", "code", "", dir)).toThrow("Unsupported language: Python")
  })

  it("creates the block dir recursively when missing", () => {
    const base = makeTempDir()
    const dir = path.join(base, "a", "b", "c")
    const { filePath } = formatRunCommand("javascript", "console.log(1)", "", dir)
    expect(existsSync(filePath)).toBe(true)
    expect(readFileSync(filePath, "utf8")).toBe("console.log(1)")
  })

  it("writes a unique file per block dir", () => {
    const dir1 = makeTempDir()
    const dir2 = makeTempDir()
    const r1 = formatRunCommand("javascript", "one", "", dir1)
    const r2 = formatRunCommand("javascript", "two", "", dir2)
    expect(r1.filePath).not.toBe(r2.filePath)
    expect(readFileSync(r1.filePath, "utf8")).toBe("one")
    expect(readFileSync(r2.filePath, "utf8")).toBe("two")
  })

  it("coverage: getRunner returns null for unknown language", () => {
    expect(getRunner("brainfuck")).toBeNull()
  })
})
