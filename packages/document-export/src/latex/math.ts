/**
 * Vetting of stored TeX before it is written into a `.tex` file. Math nodes
 * hold KaTeX-style LaTeX, which is almost LaTeX, but a stored string is data:
 * it must not be able to close its own `$`, comment out the rest of a line,
 * unbalance a group, end the document, or read files.
 */

export interface MathScan {
  /** True when the source is safe to write inside `$...$` or an equation environment. */
  safe: boolean
  reason?: string
  /** An `&` outside every group and environment: needs `aligned`. */
  topAlign: boolean
  /** A `\\` outside every group and environment: needs `gathered` or `aligned`. */
  topBreak: boolean
  /** Packages the source needs beyond amsmath, amssymb and bm. */
  packages: readonly string[]
}

const FORBIDDEN = new Set([
  "input", "include", "includeonly", "openin", "openout", "read", "readline", "write", "immediate", "newwrite", "newread",
  "closein", "closeout", "catcode", "usepackage", "RequirePackage", "documentclass", "directlua", "luaexec", "special",
  "scantokens", "endinput", "ShellEscape", "verb", "csname", "expandafter", "pdfprimitive", "errmessage", "batchmode",
  "scrollmode", "nonstopmode", "stop", "bye", "end@document", "AtBeginDocument", "AtEndDocument",
])
const PACKAGE_FOR: Readonly<Record<string, string>> = {
  cancel: "cancel", bcancel: "cancel", xcancel: "cancel", cancelto: "cancel",
  // Not a package: the \f macro the editor's KaTeX defines (equationRenderOptions), written into the preamble.
  f: "underleaf-f-macro",
  mathscr: "mathrsfs", ce: "mhchem", pu: "mhchem", textcolor: "xcolor", color: "xcolor", colorbox: "xcolor", fcolorbox: "xcolor",
}

/** Scan once, tracking braces and environments the way TeX would group them. */
export function scanMath(source: string): MathScan {
  const packages = new Set<string>()
  let depth = 0
  const environments: string[] = []
  let topAlign = false
  let topBreak = false
  const unsafe = (reason: string): MathScan => ({ safe: false, reason, topAlign, topBreak, packages: [...packages] })
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]!
    if (char === "\\") {
      const next = source[index + 1] ?? ""
      if (next === "") return unsafe("it ends with a lone backslash")
      if (/[A-Za-z@]/.test(next)) {
        let end = index + 1
        while (end < source.length && /[A-Za-z@]/.test(source[end]!)) end += 1
        const name = source.slice(index + 1, end)
        if (FORBIDDEN.has(name)) return unsafe(`it uses \\${name}`)
        const required = PACKAGE_FOR[name]
        if (required) packages.add(required)
        if (name === "begin" || name === "end") {
          const group = /^\s*\{([A-Za-z*]+)\}/.exec(source.slice(end))
          if (!group) return unsafe(`\\${name} has no environment name`)
          if (name === "begin") environments.push(group[1]!)
          else if (environments.pop() !== group[1]) return unsafe(`\\end{${group[1]}} does not match its \\begin`)
          index = end + group[0].length - 1
          continue
        }
        index = end - 1
        continue
      }
      if (next === "\\" && depth === 0 && environments.length === 0) topBreak = true
      index += 1
      continue
    }
    if (char === "%") return unsafe("it contains an unescaped % (a TeX comment)")
    if (char === "$") return unsafe("it contains an unescaped $")
    if (char === "{") depth += 1
    else if (char === "}") {
      depth -= 1
      if (depth < 0) return unsafe("it has an unmatched }")
    } else if (char === "&" && depth === 0 && environments.length === 0) topAlign = true
  }
  if (depth !== 0) return unsafe("it has an unmatched {")
  if (environments.length > 0) return unsafe(`\\begin{${environments[environments.length - 1]}} is never closed`)
  return { safe: true, topAlign, topBreak, packages: [...packages] }
}

/** Blank lines end a paragraph, which TeX rejects inside math. */
export function tidyMath(source: string): string {
  return source.replace(/\r\n?/g, "\n").replace(/\n[ \t]*(?:\n[ \t]*)+/g, "\n").trim()
}

const DISPLAY_ENVIRONMENT = /^\\begin\{(align|alignat|gather|multline|flalign|equation|eqnarray)(\*?)\}([\s\S]*)\\end\{\1\2\}$/

export interface DisplayMath {
  /** The environment lines, without a trailing newline. */
  tex: string
  /** True when the label could be attached (a numbered environment). */
  labelled: boolean
}

/**
 * The display form of a scanned equation. `\label` goes straight after the
 * `\begin`, which every numbered amsmath environment accepts.
 */
export function displayMath(source: string, scan: MathScan, options: { numbered: boolean; label?: string }): DisplayMath {
  const label = options.label ? `\\label{${options.label}}` : ""
  const whole = DISPLAY_ENVIRONMENT.exec(source)
  // An author-written align/gather block already is an environment; wrapping it in `equation` would fail.
  if (whole) {
    const starred = whole[2] === "*"
    return { tex: starred || !label ? source : source.replace(/^\\begin\{[A-Za-z]+\*?\}/, (head) => `${head}${label}`), labelled: !starred }
  }
  const star = options.numbered ? "" : "*"
  const inner = scan.topAlign ? "aligned" : scan.topBreak ? "gathered" : undefined
  const body = inner ? `\\begin{${inner}}\n${source}\n\\end{${inner}}` : source
  return { tex: `\\begin{equation${star}}${options.numbered ? label : ""}\n${body}\n\\end{equation${star}}`, labelled: options.numbered }
}
