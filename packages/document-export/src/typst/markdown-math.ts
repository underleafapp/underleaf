import { tex2typst } from "tex2typst"
import { sanitizeTypstText } from "./escape"

// Keep the output stable for document serialization while letting tex2typst
// handle the complete TeX grammar. In particular, disabling slash fractions
// preserves the function-call form expected by Typst's math syntax.
const TEX2TYPST_OPTIONS = {
  nonStrict: true,
  preferShorthands: false,
  fracToSlash: false,
  optimize: false,
} as const

interface LatexBoxReplacement {
  marker: string
  expression: string
}

/**
 * tex2typst intentionally leaves a few TeX commands as bare identifiers when
 * it does not have a direct mapping. `\boxed{...}` is one of the common
 * commands emitted by ChatGPT; in Typst, a hash-prefixed `box` is the safe
 * equivalent inside math. Replace only balanced boxed groups before handing
 * the rest of the expression to tex2typst, then put the converted contents
 * back around the resulting marker.
 */
function replaceLatexBoxCommands(formula: string): {
  source: string
  replacements: LatexBoxReplacement[]
} {
  const replacements: LatexBoxReplacement[] = []
  let source = ""
  let cursor = 0
  let markerIndex = 0

  while (cursor < formula.length) {
    const command = formula.slice(cursor).match(/\\(?:boxed|fbox)\s*\{/)
    if (!command || command.index === undefined) {
      source += formula.slice(cursor)
      break
    }

    const start = cursor + command.index
    source += formula.slice(cursor, start)
    const openBrace = start + command[0].length - 1
    let depth = 0
    let closeBrace = -1
    for (let index = openBrace; index < formula.length; index += 1) {
      const character = formula[index]
      if (character === "\\") {
        // A TeX escape cannot open or close the group. Skip its escaped
        // character so `\{` and `\}` remain part of the expression.
        index += 1
        continue
      }
      if (character === "{") depth += 1
      if (character === "}") {
        depth -= 1
        if (depth === 0) {
          closeBrace = index
          break
        }
      }
    }

    if (closeBrace < 0) {
      // Leave an unbalanced command for tex2typst. Its existing total/fallback
      // behavior is preferable to silently dropping user input.
      source += formula.slice(start)
      break
    }

    const marker = `UNDERLEAFBOX${markerIndex++}`
    replacements.push({ marker, expression: formula.slice(openBrace + 1, closeBrace) })
    // `\text{...}` becomes a quoted string in Typst, which gives us a stable
    // token that cannot be interpreted as a command or math identifier.
    source += `\\text{${marker}}`
    cursor = closeBrace + 1
  }

  return { source, replacements }
}

function convertLatexToTypstMathInternal(formula: string): string {
  // `\!` (negative thin space) is pure kerning that agents copy from LaTeX habits; tex2typst turns
  // it into `#h(-math.thin.amount)`, which Typst rejects, so drop it rather than fail the equation.
  const { source, replacements } = replaceLatexBoxCommands(formula.replace(/(?<!\\)\\!/g, ""))
  let converted: string
  try {
    converted = tex2typst(source, TEX2TYPST_OPTIONS).trim()
  } catch {
    return ""
  }

  for (const { marker, expression } of replacements) {
    const nested = convertLatexToTypstMathInternal(expression)
    if (!nested) return ""
    const token = `"${marker}"`
    if (!converted.includes(token)) return ""
    converted = converted.split(token).join(`#box[${nested}]`)
  }
  return converted
}

/**
 * Convert a LaTeX math expression to Typst math.
 *
 * Conversion is deliberately total: malformed or unsupported TeX must not
 * break document import or export. tex2typst's non-strict mode handles
 * unknown commands; parser failures return an empty expression, which the
 * callers treat as an unsupported math node.
 */
export function convertLatexToTypstMath(formula: string): string {
  const source = sanitizeTypstText(formula)
  if (!source.trim()) return ""

  return convertLatexToTypstMathInternal(source)
}
