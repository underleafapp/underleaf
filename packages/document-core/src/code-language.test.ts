import { describe, expect, it } from "vitest"
import { detectCodeLanguage, effectiveCodeLanguage } from "./code-language"

describe("detectCodeLanguage", () => {
  it.each([
    ["python", "import numpy as np\n\ndef area(r: float) -> float:\n    return np.pi * r ** 2\n\nprint(area(2))"],
    ["typescript", "interface Point { x: number; y: number }\nconst origin: Point = { x: 0, y: 0 }"],
    ["javascript", "const add = (a, b) => a + b\nconsole.log(add(1, 2))"],
    ["rust", "fn main() {\n    let mut total = 0;\n    println!(\"{}\", total);\n}"],
    ["go", "package main\n\nimport \"fmt\"\n\nfunc main() {\n\tx := 1\n\tfmt.Println(x)\n}"],
    ["json", "{\n  \"name\": \"underleaf\",\n  \"private\": true\n}"],
    ["bash", "#!/bin/bash\nnpm install\ngit status"],
    ["sql", "SELECT id, title FROM drafts WHERE owner = ?"],
    ["cpp", "#include <iostream>\nint main() {\n  std::cout << 1;\n}"],
    ["css", ".card {\n  color: red;\n  margin: 0 auto;\n}"],
    ["latex", "\\begin{equation}\n\\frac{a}{b}\n\\end{equation}"],
  ])("recognizes %s", (language, code) => {
    expect(detectCodeLanguage(code)).toBe(language)
  })

  it("does not guess from plain prose or empty text", () => {
    expect(detectCodeLanguage("Just a sentence about nothing in particular.")).toBeUndefined()
    expect(detectCodeLanguage("   ")).toBeUndefined()
  })

  it("stays fast on long text that matches nothing", () => {
    const started = performance.now()
    detectCodeLanguage("word ".repeat(2000) + "\n" + "a-b ".repeat(2000))
    expect(performance.now() - started).toBeLessThan(100)
  })

  it("keeps a language the author picked and guesses only for unset or auto", () => {
    expect(effectiveCodeLanguage("Ruby", "print(1)")).toBe("ruby")
    expect(effectiveCodeLanguage("auto", "print('x')\nimport os")).toBe("python")
    expect(effectiveCodeLanguage(undefined, "")).toBeUndefined()
  })
})
