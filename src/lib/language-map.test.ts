import { describe, it, expect } from "vitest"
import { EXTENSION_TO_LANGUAGE, CODE_EXTENSIONS, getLanguageFromExtension, isCodeFile } from "./language-map"

describe("EXTENSION_TO_LANGUAGE", () => {
  it("maps common extensions correctly", () => {
    expect(EXTENSION_TO_LANGUAGE["py"]).toBe("python")
    expect(EXTENSION_TO_LANGUAGE["js"]).toBe("javascript")
    expect(EXTENSION_TO_LANGUAGE["ts"]).toBe("typescript")
    expect(EXTENSION_TO_LANGUAGE["rs"]).toBe("rust")
    expect(EXTENSION_TO_LANGUAGE["cpp"]).toBe("cpp")
    expect(EXTENSION_TO_LANGUAGE["md"]).toBe("markdown")
  })

  it("maps multiple yaml extensions", () => {
    expect(EXTENSION_TO_LANGUAGE["yaml"]).toBe("yaml")
    expect(EXTENSION_TO_LANGUAGE["yml"]).toBe("yaml")
  })

  it("maps html and htm", () => {
    expect(EXTENSION_TO_LANGUAGE["html"]).toBe("html")
    expect(EXTENSION_TO_LANGUAGE["htm"]).toBe("html")
  })
})

describe("CODE_EXTENSIONS", () => {
  it("contains all keys from EXTENSION_TO_LANGUAGE", () => {
    for (const ext of Object.keys(EXTENSION_TO_LANGUAGE)) {
      expect(CODE_EXTENSIONS.has(ext)).toBe(true)
    }
  })

  it("does not contain unknown extensions", () => {
    expect(CODE_EXTENSIONS.has("xyz")).toBe(false)
  })
})

describe("getLanguageFromExtension", () => {
  it("returns language for known extension", () => {
    expect(getLanguageFromExtension("script.py")).toBe("python")
    expect(getLanguageFromExtension("main.rs")).toBe("rust")
  })

  it("returns null for unknown extension", () => {
    expect(getLanguageFromExtension("file.xyz")).toBeNull()
  })

  it("returns null for no extension", () => {
    expect(getLanguageFromExtension("Makefile")).toBeNull()
  })

  it("handles uppercase extension", () => {
    expect(getLanguageFromExtension("script.PY")).toBe("python")
    expect(getLanguageFromExtension("file.JS")).toBe("javascript")
  })

  it("handles dotted filenames", () => {
    expect(getLanguageFromExtension("component.test.ts")).toBe("typescript")
  })
})

describe("isCodeFile", () => {
  it("returns true for code files", () => {
    expect(isCodeFile(new File([], "main.py"))).toBe(true)
    expect(isCodeFile(new File([], "index.js"))).toBe(true)
    expect(isCodeFile(new File([], "style.css"))).toBe(true)
  })

  it("returns false for non-code files", () => {
    expect(isCodeFile(new File([], "readme.txt"))).toBe(false)
    expect(isCodeFile(new File([], "image.png"))).toBe(false)
    expect(isCodeFile(new File([], "data.csv"))).toBe(false)
  })

  it("returns false for file with no extension", () => {
    expect(isCodeFile(new File([], "Makefile"))).toBe(false)
  })
})
