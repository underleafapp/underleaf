import { describe, it, expect, afterAll } from "vitest"
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { sanitizeFileName, shellEscape, shWrap, formatPtyLine, formatRunCommand } from "./runner.ts"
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

  it("keeps underscores for non-empty input that would otherwise be discarded", () => {
    expect(sanitizeFileName("///")).toBe("___")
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

describe("shWrap", () => {
  it("wraps the command in sh -c double quotes", () => {
    expect(shWrap("ls -la")).toBe('sh -c "ls -la"')
  })

  it("escapes double quotes, dollar signs, backslashes and backticks", () => {
    expect(shWrap('echo "$HOME"')).toBe('sh -c "echo \\"\\$HOME\\""')
    expect(shWrap("`date`")).toBe('sh -c "\\`date\\`"')
    expect(shWrap("a\\b")).toBe('sh -c "a\\\\b"')
  })

  it("leaves single quotes untouched", () => {
    expect(shWrap("echo 'hi'")).toBe('sh -c "echo \'hi\'"')
  })
})

describe("formatPtyLine", () => {
  it("wraps the command in sh -c and appends a newline", () => {
    expect(formatPtyLine("ls -la")).toBe('sh -c "ls -la"\n')
  })

  it("escapes shell metacharacters inside the wrap", () => {
    expect(formatPtyLine('echo "$x"')).toBe('sh -c "echo \\"\\$x\\""\n')
  })
})

describe("formatRunCommand", () => {
  it("writes the code file at ${blockDir}/source.<ext> with the exact code", () => {
    const dir = makeTempDir()
    const code = "print('hello')"
    const { filePath } = formatRunCommand("python", code, "", dir)

    expect(filePath).toBe(path.join(dir, "source.py"))
    expect(existsSync(filePath)).toBe(true)
    expect(readFileSync(filePath, "utf8")).toBe(code)
  })

  it("writes a correct file for every supported language in code-runners", () => {
    const code = "x = 1\n"
    for (const [language, runner] of Object.entries(LANGUAGE_RUNNERS)) {
      if (!runner) continue
      const dir = makeTempDir()
      const { filePath } = formatRunCommand(language, code, "", dir)
      expect(filePath).toBe(path.join(dir, `source${runner.extension}`))
      expect(existsSync(filePath)).toBe(true)
      expect(readFileSync(filePath, "utf8")).toBe(code)
    }
  })

  it("builds the expected command template for each supported language", () => {
    const code = "print(1)"
    for (const [language, runner] of Object.entries(LANGUAGE_RUNNERS)) {
      if (!runner) continue
      const dir = makeTempDir()
      const file = shellEscape(path.join(dir, `source${runner.extension}`))
      const name = shellEscape(path.join(dir, "source"))
      const expectedRun = runner.command
        .replaceAll("{file}", file)
        .replaceAll("{name}", name)
        .replaceAll("{out}", name)
        .replaceAll("{dir}", shellEscape(dir))
        .replaceAll("{args}", "")
      const expected = runner.compile
        ? `${runner.compile.command
            .replaceAll("{file}", file)
            .replaceAll("{name}", name)
            .replaceAll("{out}", name)
            .replaceAll("{dir}", shellEscape(dir))
            .replaceAll("{args}", "")} && ${expectedRun}`
        : expectedRun

      const { command } = formatRunCommand(language, code, "", dir)
      expect(command).toBe(expected)
    }
  })

  it("shell-escapes a single args string into the command", () => {
    const dir = makeTempDir()
    const { command } = formatRunCommand("python", "print(1)", "hello world", dir)
    expect(command).toBe(`python3 '${path.join(dir, "source.py")}' 'hello world'`)
  })

  it("shell-escapes args containing single quotes", () => {
    const dir = makeTempDir()
    const { command } = formatRunCommand("python", "print(1)", "it's", dir)
    expect(command).toBe(`python3 '${path.join(dir, "source.py")}' 'it'\\''s'`)
  })

  it("leaves the command un-args-suffixed when args are empty or whitespace", () => {
    const dir = makeTempDir()
    expect(formatRunCommand("python", "print(1)", "", dir).command).toBe(`python3 '${path.join(dir, "source.py")}' `)
    expect(formatRunCommand("python", "print(1)", "   ", dir).command).toBe(`python3 '${path.join(dir, "source.py")}' `)
  })

  it("chains compile + run with && for compiled languages", () => {
    const dir = makeTempDir()
    const { command } = formatRunCommand("cpp", "int main(){}", "run me", dir)
    expect(command).toBe(
      `g++ -o '${path.join(dir, "source")}' '${path.join(dir, "source.cpp")}' && '${path.join(dir, "source")}' 'run me'`,
    )
  })

  it("escapes the block dir path into the command", () => {
    const base = makeTempDir()
    const dir = path.join(base, "my blocks")
    const { command } = formatRunCommand("bash", "echo hi", "", dir)
    expect(command).toBe(`bash '${path.join(dir, "source.sh")}' `)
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
