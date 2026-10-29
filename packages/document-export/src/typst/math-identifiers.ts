import { TYPST_MATH_IDENTIFIERS } from "./math-scope.generated"

/**
 * Multi-letter identifiers in converted Typst math that Typst cannot
 * resolve. The LaTeX converter passes unknown commands through as names
 * (`\lVert` → `lVert`), and a single unknown name fails the whole document,
 * so these must be caught before the math is emitted. Strings, comments,
 * code expressions after `#`, named arguments and symbol modifiers (`arrow.r`)
 * are skipped.
 */
export function unknownMathIdentifiers(math: string): string[] {
  const unknown = new Set<string>()
  for (let index = 0; index < math.length;) {
    const char = math[index]
    if (char === "\\") {
      index += 2
      continue
    }
    if (char === "/" && math[index + 1] === "/") {
      // Line comment, e.g. from a LaTeX `% note`.
      while (index < math.length && math[index] !== "\n") index += 1
      continue
    }
    if (char === '"') {
      index += 1
      while (index < math.length && math[index] !== '"') index += math[index] === "\\" ? 2 : 1
      index += 1
      continue
    }
    if (char === "#") {
      index += 1
      while (index < math.length && /[A-Za-z0-9_-]/.test(math[index])) index += 1
      continue
    }
    if (/[A-Za-z]/.test(char)) {
      let end = index
      while (end < math.length && /[A-Za-z]/.test(math[end])) end += 1
      const name = math.slice(index, end)
      // `delim:` in mat(delim: "[", …) is a named argument, not a variable.
      const namedArgument = /^\s*:(?!:)/.test(math.slice(end))
      if (name.length > 1 && !namedArgument && !TYPST_MATH_IDENTIFIERS.has(name)) unknown.add(name)
      // Skip `.modifier` chains attached to a symbol.
      while (math[end] === "." && /[A-Za-z]/.test(math[end + 1] ?? "")) {
        end += 1
        while (end < math.length && /[A-Za-z]/.test(math[end])) end += 1
      }
      index = end
      continue
    }
    index += 1
  }
  return [...unknown]
}
