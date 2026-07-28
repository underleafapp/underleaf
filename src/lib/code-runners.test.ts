import { describe, it, expect } from "vitest"
import { LANGUAGE_RUNNERS, getRunner } from "./code-runners"

describe("LANGUAGE_RUNNERS", () => {
  it("has runner configs for all executable languages", () => {
    const executable = ["python", "javascript", "typescript", "java", "cpp", "c", "go", "rust", "bash", "csharp", "sql", "html"]
    for (const lang of executable) {
      expect(LANGUAGE_RUNNERS[lang]).not.toBeNull()
    }
  })

  it("marks non-executable languages as null", () => {
    const nonExecutable = ["css", "json", "yaml", "markdown"]
    for (const lang of nonExecutable) {
      expect(LANGUAGE_RUNNERS[lang]).toBeNull()
    }
  })

  it("includes compile config for compiled languages", () => {
    expect(LANGUAGE_RUNNERS.cpp?.compile).toBeDefined()
    expect(LANGUAGE_RUNNERS.c?.compile).toBeDefined()
    expect(LANGUAGE_RUNNERS.rust?.compile).toBeDefined()
  })

  it("does not include compile config for interpreted languages", () => {
    expect(LANGUAGE_RUNNERS.python?.compile).toBeUndefined()
    expect(LANGUAGE_RUNNERS.javascript?.compile).toBeUndefined()
    expect(LANGUAGE_RUNNERS.go?.compile).toBeUndefined()
  })

  it("uses correct file extensions", () => {
    expect(LANGUAGE_RUNNERS.python?.extension).toBe(".py")
    expect(LANGUAGE_RUNNERS.rust?.extension).toBe(".rs")
    expect(LANGUAGE_RUNNERS.java?.extension).toBe(".java")
    expect(LANGUAGE_RUNNERS.cpp?.extension).toBe(".cpp")
  })
})

describe("getRunner", () => {
  it("returns runner config for known language", () => {
    const runner = getRunner("python")
    expect(runner).toEqual(LANGUAGE_RUNNERS.python)
  })

  it("returns null for unknown language", () => {
    expect(getRunner("brainfuck")).toBeNull()
  })

  it("returns null for null-mapped language", () => {
    expect(getRunner("css")).toBeNull()
  })

  it("is case-sensitive", () => {
    expect(getRunner("Python")).toBeNull()
    expect(getRunner("PYTHON")).toBeNull()
  })
})
