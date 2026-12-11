import { describe, expect, it } from "vitest"

import { codeBlockContent, codeBlockLanguage } from "./code-block-content"

describe("codeBlockContent", () => {
  it("preserves line boundaries for multiline code actions", () => {
    expect(codeBlockContent({
      type: "code_block",
      children: [
        { type: "code_line", children: [{ text: "const a = 1;" }] },
        { type: "code_line", children: [{ text: "console.log(a);" }] },
      ],
    })).toBe("const a = 1;\nconsole.log(a);")
  })

  it("does not crash on schema-valid nodes with an unexpected child shape", () => {
    expect(codeBlockContent({ type: "code_block", children: [{ text: "legacy" }] })).toBe("legacy")
  })

  it("normalizes schema-passthrough language fields before renderer string access", () => {
    expect(codeBlockLanguage({ unexpected: true })).toBe("auto")
    expect(codeBlockLanguage("  typescript  ")).toBe("typescript")
  })
})

import { codeBlockLanguages, getCodeBlockLanguageLabel, matchesCodeLanguage } from './code-block-languages'
it.each([['js', 'JavaScript'], ['ts', 'TypeScript'], ['py', 'Python'], ['yml', 'YAML']])('B75: language alias %s is discoverable and labeled %s', (alias, label) => {
  expect(getCodeBlockLanguageLabel(alias)).toBe(label)
  expect(codeBlockLanguages.filter(language => matchesCodeLanguage(language, alias)).map(language => language.label)).toContain(label)
})
