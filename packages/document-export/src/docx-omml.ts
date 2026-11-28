/**
 * Word equations (OMML, `<m:oMath>`) to LaTeX. Mammoth ignores them, so the
 * DOCX importer converts them first and carries the LaTeX through as text.
 * Covers what Word's equation editor and chat-tool exports write: runs,
 * fractions, scripts, roots, n-ary operators, delimiters, functions, accents,
 * limits and matrices. Anything else is reported as unsupported so the caller
 * can fall back to the equation's plain text instead of dropping it.
 */

const SYMBOLS: Readonly<Record<string, string>> = {
  "α": "\\alpha", "β": "\\beta", "γ": "\\gamma", "δ": "\\delta", "ε": "\\epsilon", "ζ": "\\zeta", "η": "\\eta", "θ": "\\theta",
  "ι": "\\iota", "κ": "\\kappa", "λ": "\\lambda", "μ": "\\mu", "ν": "\\nu", "ξ": "\\xi", "π": "\\pi", "ρ": "\\rho", "σ": "\\sigma",
  "τ": "\\tau", "υ": "\\upsilon", "φ": "\\phi", "χ": "\\chi", "ψ": "\\psi", "ω": "\\omega", "Γ": "\\Gamma", "Δ": "\\Delta",
  "Θ": "\\Theta", "Λ": "\\Lambda", "Ξ": "\\Xi", "Π": "\\Pi", "Σ": "\\Sigma", "Φ": "\\Phi", "Ψ": "\\Psi", "Ω": "\\Omega",
  "×": "\\times", "÷": "\\div", "±": "\\pm", "∓": "\\mp", "·": "\\cdot", "∙": "\\cdot", "≤": "\\le", "≥": "\\ge", "≠": "\\ne",
  "≈": "\\approx", "≡": "\\equiv", "∞": "\\infty", "∂": "\\partial", "∇": "\\nabla", "∈": "\\in", "∉": "\\notin", "⊂": "\\subset",
  "⊆": "\\subseteq", "∪": "\\cup", "∩": "\\cap", "→": "\\to", "←": "\\leftarrow", "⇒": "\\Rightarrow", "⇔": "\\Leftrightarrow",
  "∀": "\\forall", "∃": "\\exists", "…": "\\ldots", "⋯": "\\cdots", "−": "-", "∑": "\\sum", "∏": "\\prod", "∫": "\\int", "∮": "\\oint",
  "√": "\\sqrt", "∝": "\\propto", "∼": "\\sim", "≪": "\\ll", "≫": "\\gg", "′": "'", "°": "^\\circ",
}
const FUNCTIONS = new Set(["sin", "cos", "tan", "cot", "sec", "csc", "log", "ln", "exp", "lim", "max", "min", "sup", "inf", "det", "arg", "gcd", "sinh", "cosh", "tanh", "arcsin", "arccos", "arctan"])
const ACCENTS: Readonly<Record<string, string>> = { "̂": "hat", "̃": "tilde", "̄": "bar", "⃗": "vec", "̇": "dot", "̈": "ddot", "^": "hat", "~": "tilde" }
const DELIMITERS: Readonly<Record<string, string>> = { "{": "\\{", "}": "\\}", "⟨": "\\langle", "⟩": "\\rangle", "⌊": "\\lfloor", "⌋": "\\rfloor", "⌈": "\\lceil", "⌉": "\\rceil", "‖": "\\|", "|": "|" }

export interface OmmlResult {
  latex: string
  /** True when part of the equation used an element this converter does not know. */
  unsupported: boolean
  /** The equation's plain text, for a fallback when LaTeX cannot be produced. */
  text: string
}

function local(node: Element): string {
  const name = node.localName || node.tagName
  return name.includes(":") ? name.slice(name.indexOf(":") + 1) : name
}

function child(node: Element, name: string): Element | undefined {
  return Array.from(node.children).find((entry) => local(entry) === name)
}

function attribute(node: Element | undefined, name: string): string | undefined {
  if (!node) return undefined
  return node.getAttribute(`m:${name}`) ?? node.getAttribute(name) ?? undefined
}

function symbol(text: string): string {
  let out = ""
  for (const char of text) {
    const mapped = SYMBOLS[char]
    if (mapped) out += `${mapped}${/[a-z]$/i.test(mapped) ? " " : ""}`
    else if (/[#$%&_{}~^\\]/.test(char)) out += `\\${char === "\\" ? "backslash " : char}`
    else out += char
  }
  return out
}

function group(value: string): string {
  return `{${value.trim()}}`
}

export function ommlToLatex(root: Element): OmmlResult {
  let unsupported = false

  const kids = (node: Element | undefined): string => (node ? Array.from(node.children).map(render).join("") : "")

  const run = (node: Element): string => {
    const text = Array.from(node.children).filter((entry) => local(entry) === "t").map((entry) => entry.textContent ?? "").join("")
    if (!text) return ""
    const style = attribute(child(node, "rPr") && child(child(node, "rPr")!, "sty"), "val")
    if (style === "p" && /[A-Za-z]{2,}/.test(text)) return FUNCTIONS.has(text) ? `\\${text} ` : `\\mathrm{${symbol(text)}} `
    return `${symbol(text)} `
  }

  function render(node: Element): string {
    switch (local(node)) {
      case "r": return run(node)
      case "e": case "num": case "den": case "sub": case "sup": case "deg": case "lim": case "fName": case "oMath": return kids(node)
      case "f": return `\\frac${group(kids(child(node, "num")))}${group(kids(child(node, "den")))} `
      case "sSup": return `${group(kids(child(node, "e")))}^${group(kids(child(node, "sup")))} `
      case "sSub": return `${group(kids(child(node, "e")))}_${group(kids(child(node, "sub")))} `
      case "sSubSup": return `${group(kids(child(node, "e")))}_${group(kids(child(node, "sub")))}^${group(kids(child(node, "sup")))} `
      case "rad": {
        const degree = kids(child(node, "deg")).trim()
        return `\\sqrt${degree ? `[${degree}]` : ""}${group(kids(child(node, "e")))} `
      }
      case "nary": {
        const properties = child(node, "naryPr")
        const operator = attribute(child(properties ?? node, "chr"), "val") ?? "∫"
        const lower = kids(child(node, "sub")).trim()
        const upper = kids(child(node, "sup")).trim()
        return `${symbol(operator).trim()}${lower ? `_${group(lower)}` : ""}${upper ? `^${group(upper)}` : ""} ${kids(child(node, "e"))}`
      }
      case "d": {
        const properties = child(node, "dPr")
        const open = attribute(child(properties ?? node, "begChr"), "val") ?? "("
        const close = attribute(child(properties ?? node, "endChr"), "val") ?? ")"
        const separator = attribute(child(properties ?? node, "sepChr"), "val") ?? ","
        const delimiter = (value: string) => value === "" ? "." : DELIMITERS[value] ?? value
        const parts = Array.from(node.children).filter((entry) => local(entry) === "e").map(render)
        return `\\left${delimiter(open)} ${parts.join(` ${symbol(separator)} `)} \\right${delimiter(close)} `
      }
      case "func": {
        const name = kids(child(node, "fName")).trim()
        const plain = name.replace(/[\\\s{}]|mathrm/g, "")
        return `${FUNCTIONS.has(plain) ? `\\${plain}` : `\\operatorname${group(name)}`} ${kids(child(node, "e"))}`
      }
      case "acc": {
        const accent = ACCENTS[attribute(child(child(node, "accPr") ?? node, "chr"), "val") ?? "̂"]
        if (!accent) { unsupported = true; return kids(child(node, "e")) }
        return `\\${accent}${group(kids(child(node, "e")))} `
      }
      case "bar": return `\\overline${group(kids(child(node, "e")))} `
      case "limLow": return `\\underset${group(kids(child(node, "lim")))}${group(kids(child(node, "e")))} `
      case "limUpp": return `\\overset${group(kids(child(node, "lim")))}${group(kids(child(node, "e")))} `
      case "m": {
        const rows = Array.from(node.children).filter((entry) => local(entry) === "mr")
          .map((row) => Array.from(row.children).filter((entry) => local(entry) === "e").map(render).join(" & "))
        return `\\begin{matrix} ${rows.join(" \\\\ ")} \\end{matrix} `
      }
      case "eqArr": {
        const rows = Array.from(node.children).filter((entry) => local(entry) === "e").map(render)
        return `\\begin{aligned} ${rows.join(" \\\\ ")} \\end{aligned} `
      }
      case "oMathPara": return Array.from(node.children).map(render).join(" \\\\ ")
      case "rPr": case "ctrlPr": case "fPr": case "dPr": case "naryPr": case "radPr": case "sSupPr": case "sSubPr": case "sSubSupPr": case "accPr": case "funcPr": case "mPr": case "barPr": return ""
      default:
        unsupported = true
        return kids(node)
    }
  }

  const latex = render(root).replace(/\s+/g, " ").trim()
  return { latex, unsupported, text: (root.textContent ?? "").replace(/\s+/g, " ").trim() }
}
