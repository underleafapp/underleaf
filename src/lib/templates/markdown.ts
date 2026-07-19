import { marked, type Token, type Tokens } from "marked"

const MATH_PLACEHOLDER = "\x00MATH\x00"
const DISPLAY_MATH_PLACEHOLDER = "\x00DMATH\x00"
const UL_START = "\x00UL\x00"
const UL_END = "\x00/UL\x00"

function decodeHtmlEntities(text: string): string {
  const entities: Record<string, string> = {
    "&amp;": "&",
    "&lt;": "<",
    "&gt;": ">",
    "&quot;": '"',
    "&#39;": "'",
    "&#x27;": "'",
    "&apos;": "'",
    "&nbsp;": " ",
  }
  return text.replace(/&(?:amp|lt|gt|quot|#39|#x27|apos|nbsp);/gi, (match) => entities[match.toLowerCase()] || match)
}

function escapeTypst(text: string): string {
  return decodeHtmlEntities(text)
    .replace(/\\/g, "\\\\")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]")
    .replace(/#/g, "\\#")
    .replace(/\$/g, "\\$")
    .replace(/</g, "\\<")
    .replace(/>/g, "\\>")
}

function escapeTypstString(text: string): string {
  return decodeHtmlEntities(text)
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
}

function protectMath(md: string): { text: string; mathBlocks: string[]; displayMathBlocks: string[] } {
  const mathBlocks: string[] = []
  const displayMathBlocks: string[] = []

  let text = md.replace(/\$\$(.+?)\$\$/gs, (_, m: string) => {
    displayMathBlocks.push(m)
    return DISPLAY_MATH_PLACEHOLDER
  })

  text = text.replace(/\$(.+?)\$/g, (_, m: string) => {
    mathBlocks.push(m)
    return MATH_PLACEHOLDER
  })

  return { text, mathBlocks, displayMathBlocks }
}

function restoreMath(typst: string, mathBlocks: string[], displayMathBlocks: string[]): string {
  let result = typst
  let mi = 0
  let di = 0
  result = result.replace(new RegExp(DISPLAY_MATH_PLACEHOLDER, "g"), () => {
    const original = displayMathBlocks[di++]
    const converted = convertLatexToTypstMath(original)
    return `$\n${converted}\n$`
  })
  result = result.replace(new RegExp(MATH_PLACEHOLDER, "g"), () => {
    const original = mathBlocks[mi++]
    const converted = convertLatexToTypstMath(original)
    return `$${converted}$`
  })
  return result
}

function renderInline(tokens: Token[]): string {
  return tokens.map(renderInlineToken).join("")
}

function renderInlineToken(token: Token): string {
  switch (token.type) {
    case "text": {
      const t = token as Tokens.Text
      if (t.tokens && t.tokens.length > 0) return renderInline(t.tokens)
      return escapeTypst(t.text)
    }
    case "strong": {
      const content = renderInline((token as Tokens.Strong).tokens)
      if (!content.trim()) return ""
      return `#strong[${content}]`
    }
    case "em": {
      const content = renderInline((token as Tokens.Em).tokens)
      if (!content.trim()) return ""
      return `#emph[${content}]`
    }
    case "codespan":
      return `\`${(token as Tokens.Codespan).text}\``
    case "link":
      return `#link("${escapeTypstString((token as Tokens.Link).href)}")[${renderInline((token as Tokens.Link).tokens)}]`
    case "image":
      return ""
    case "del":
      return `#strike[${renderInline((token as Tokens.Del).tokens)}]`
    default:
      return escapeTypst((token as any).text || (token as any).raw || "")
  }
}

function renderBlock(token: Token): string {
  switch (token.type) {
    case "paragraph": {
      const content = renderInline((token as Tokens.Paragraph).tokens)
      if (!content.trim()) return ""
      return `${content}\n\n`
    }
    case "heading": {
      const heading = token as Tokens.Heading
      const content = renderInline(heading.tokens)
      const depth = Math.min(heading.depth, 4)
      return `${"=".repeat(depth)} ${content}\n\n`
    }
    case "code": {
      const code = token as Tokens.Code
      const lang = code.lang || "text"
      const text = code.text.replace(/^\n+|\n+$/g, "")
      return `\`\`\`${lang}\n${text}\n\`\`\`\n\n`
    }
    case "list": {
      const list = token as Tokens.List
      const prefix = list.ordered ? "+ " : "- "
      const items = list.items
        .map((item) => {
          const text = item.tokens ? item.tokens.map(renderInlineToken).join("") : escapeTypst(item.text)
          return `${prefix}${text.trim()}`
        })
        .join("\n")
      return `${items}\n\n`
    }
    case "blockquote": {
      const bq = token as Tokens.Blockquote
      const content = bq.tokens.map(renderBlock).join("").trim()
      return `#block(fill: luma(245), inset: 8pt, width: 100%)[\n${content}\n]\n\n`
    }
    case "hr":
      return "#v(0.5em)\n#line(length: 100%, stroke: 0.5pt)\n#v(0.5em)\n\n"
    case "space":
      return ""
    default:
      return ""
  }
}

export function renderMarkdown(md: string): string {
  if (!md || !md.trim()) return ""
  const { text, mathBlocks, displayMathBlocks } = protectMath(md)
  const text2 = text
    .replace(/<u>/g, UL_START)
    .replace(/<\/u>/g, UL_END)
    .replace(/^\\---$/gm, "---")
  const tokens = marked.lexer(text2)
  const rendered = tokens.map(renderBlock).join("").trim()
  const withUnderline = rendered.replace(
    new RegExp(`${escapeRegex(UL_START)}(.*?)${escapeRegex(UL_END)}`, "gs"),
    (_, content) => `#underline[${content}]`
  )
  return restoreMath(withUnderline, mathBlocks, displayMathBlocks)
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

const TYPST_MATH_KEYWORDS = new Set([
  "alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta", "iota", "kappa", "lambda", "mu", "nu", "xi", "pi", "rho", "sigma", "tau", "upsilon", "phi", "chi", "psi", "omega",
  "Gamma", "Delta", "Theta", "Lambda", "Xi", "Pi", "Sigma", "Upsilon", "Phi", "Psi", "Omega",
  "sin", "cos", "tan", "csc", "sec", "cot", "sinh", "cosh", "tanh", "log", "ln", "lim", "max", "min", "det", "exp", "arcsin", "arccos", "arctan",
  "sum", "product", "coprod", "integral", "dif", "diff", "mod", "to", "in", "subset", "superset", "exists", "forall", "not", "and", "or", "xor", "times", "div", "approx", "ast", "star", "dagger", "ddagger", "bullet", "circ", "circle", "dot", "hat", "tilde", "bar", "vec", "arr", "align", "bold", "italic", "upright", "bb", "cal", "frak", "mono", "sans", "serif", "sqrt", "frac", "abs", "floor", "ceil", "round", "norm", "tr", "diag", "grad", "rot", "curl", "Re", "Im", "infinity", "plusminus", "pm", "mp", "hbar", "nabla", "partial", "quad", "wide", "limit", "limits", "eq", "neq", "gt", "lt", "gte", "lte"
])

const LATEX_COMMAND_MAP: Record<string, string> = {
  "alpha": "alpha",
  "beta": "beta",
  "gamma": "gamma",
  "delta": "delta",
  "epsilon": "epsilon",
  "zeta": "zeta",
  "eta": "eta",
  "theta": "theta",
  "iota": "iota",
  "kappa": "kappa",
  "lambda": "lambda",
  "mu": "mu",
  "nu": "nu",
  "xi": "xi",
  "pi": "pi",
  "rho": "rho",
  "sigma": "sigma",
  "tau": "tau",
  "upsilon": "upsilon",
  "phi": "phi",
  "chi": "chi",
  "psi": "psi",
  "omega": "omega",
  "varpi": "pi.alt",
  "varrho": "rho.alt",
  "varsigma": "sigma.alt",
  "varphi": "phi.alt",
  "Gamma": "Gamma",
  "Delta": "Delta",
  "Theta": "Theta",
  "Lambda": "Lambda",
  "Xi": "Xi",
  "Pi": "Pi",
  "Sigma": "Sigma",
  "Upsilon": "Upsilon",
  "Phi": "Phi",
  "Psi": "Psi",
  "Omega": "Omega",
  "sum": "sum",
  "prod": "product",
  "coprod": "coprod",
  "int": "integral",
  "iint": "integral.double",
  "iiint": "integral.triple",
  "oint": "integral.contour",
  "partial": "partial",
  "nabla": "nabla",
  "grad": "grad",
  "div": "div",
  "rot": "rot",
  "curl": "curl",
  "le": "le",
  "leq": "le",
  "ge": "ge",
  "geq": "ge",
  "neq": "neq",
  "ne": "neq",
  "approx": "approx",
  "sim": "tilde.op",
  "simeq": "simeq",
  "equiv": "equiv",
  "cong": "cong",
  "propto": "propto",
  "forall": "forall",
  "exists": "exists",
  "neg": "not",
  "land": "and",
  "lor": "or",
  "cap": "sect",
  "cup": "union",
  "in": "in",
  "notin": "in.not",
  "subset": "subset",
  "subseteq": "subset.eq",
  "supset": "supset",
  "supseteq": "supset.eq",
  "emptyset": "emptyset",
  "infty": "infinity",
  "times": "times",
  "cdot": "dot.c",
  "pm": "pm",
  "mp": "mp",
  "ast": "ast",
  "star": "star",
  "dagger": "dagger",
  "ddagger": "ddagger",
  "bullet": "bullet",
  "circ": "circle",
  "hbar": "hbar",
  "to": "->",
  "gets": "<-",
  "rightarrow": "->",
  "leftarrow": "<-",
  "leftrightarrow": "<->",
  "Rightarrow": "=>",
  "Leftarrow": "<=",
  "Leftrightarrow": "<=>",
  "iff": "<=>",
  "implies": "=>",
  "quad": " quad ",
  "qquad": " wide ",
}

const MATH_FUNCTIONS = ["sin", "cos", "tan", "csc", "sec", "cot", "sinh", "cosh", "tanh", "log", "ln", "lim", "max", "min", "det", "exp", "arcsin", "arccos", "arctan"]
for (const fn of MATH_FUNCTIONS) {
  LATEX_COMMAND_MAP[fn] = fn
}

function parseBraceGroup(str: string, startIndex: number): { content: string; endIndex: number } | null {
  let depth = 0
  let content = ""
  let i = startIndex
  while (i < str.length && str[i] !== "{") {
    i++
  }
  if (i >= str.length) return null
  
  for (; i < str.length; i++) {
    const char = str[i]
    if (char === "{") {
      depth++
      if (depth > 1) {
        content += char
      }
    } else if (char === "}") {
      depth--
      if (depth === 0) {
        return { content, endIndex: i }
      }
      content += char
    } else {
      if (depth > 0) {
        content += char
      }
    }
  }
  return null
}

function convertFractions(str: string): string {
  let result = str
  let index: number
  while ((index = result.indexOf("\\frac")) !== -1) {
    const startOfBrace1 = index + 5
    const group1 = parseBraceGroup(result, startOfBrace1)
    if (!group1) {
      result = result.substring(0, index) + "frac" + result.substring(index + 5)
      continue
    }
    const group2 = parseBraceGroup(result, group1.endIndex + 1)
    if (!group2) {
      result = result.substring(0, index) + "frac" + result.substring(index + 5)
      continue
    }
    
    const num = convertFractions(group1.content)
    const den = convertFractions(group2.content)
    
    result = result.substring(0, index) + `frac(${num}, ${den})` + result.substring(group2.endIndex + 1)
  }
  return result
}

function convertSubSups(str: string): string {
  let result = str
  let index: number
  
  while ((index = result.indexOf("_{")) !== -1) {
    const group = parseBraceGroup(result, index + 1)
    if (!group) {
      result = result.replace("_{", "_(")
      continue
    }
    const content = convertSubSups(group.content)
    result = result.substring(0, index) + `_(${content})` + result.substring(group.endIndex + 1)
  }
  
  while ((index = result.indexOf("^{")) !== -1) {
    const group = parseBraceGroup(result, index + 1)
    if (!group) {
      result = result.replace("^{", "^(")
      continue
    }
    const content = convertSubSups(group.content)
    result = result.substring(0, index) + `^(${content})` + result.substring(group.endIndex + 1)
  }
  
  return result
}

function convertSqrt(str: string): string {
  let result = str
  let index: number
  while ((index = result.indexOf("\\sqrt")) !== -1) {
    const group = parseBraceGroup(result, index + 5)
    if (!group) {
      result = result.substring(0, index) + "sqrt" + result.substring(index + 5)
      continue
    }
    const content = convertSqrt(group.content)
    result = result.substring(0, index) + `sqrt(${content})` + result.substring(group.endIndex + 1)
  }
  return result
}

function convertTextAndMathrm(str: string): string {
  let result = str
  let index: number
  const markers = ["\\text", "\\mathrm"]
  for (const marker of markers) {
    while ((index = result.indexOf(marker)) !== -1) {
      const group = parseBraceGroup(result, index + marker.length)
      if (!group) {
        result = result.substring(0, index) + result.substring(index + marker.length)
        continue
      }
      const content = group.content.replace(/"/g, '\\"')
      result = result.substring(0, index) + `"${content}"` + result.substring(group.endIndex + 1)
    }
  }
  return result
}

function convertFontCommands(str: string): string {
  let result = str
  const mappings: Record<string, string> = {
    "\\mathbf": "bold",
    "\\mathit": "italic",
    "\\mathcal": "cal",
    "\\mathbb": "bb",
    "\\mathfrak": "frak",
  }
  
  for (const [cmd, typstFunc] of Object.entries(mappings)) {
    let index: number
    while ((index = result.indexOf(cmd)) !== -1) {
      const group = parseBraceGroup(result, index + cmd.length)
      if (!group) {
        result = result.substring(0, index) + typstFunc + result.substring(index + cmd.length)
        continue
      }
      const content = convertFontCommands(group.content)
      result = result.substring(0, index) + `${typstFunc}(${content})` + result.substring(group.endIndex + 1)
    }
  }
  return result
}

function convertAccents(str: string): string {
  let result = str
  const accents = ["\\bar", "\\hat", "\\tilde", "\\vec", "\\dot", "\\ddot"]
  for (const acc of accents) {
    let index: number
    const typstFunc = acc.substring(1)
    while ((index = result.indexOf(acc)) !== -1) {
      const group = parseBraceGroup(result, index + acc.length)
      if (!group) {
        result = result.substring(0, index) + typstFunc + result.substring(index + acc.length)
        continue
      }
      const content = convertAccents(group.content)
      result = result.substring(0, index) + `${typstFunc}(${content})` + result.substring(group.endIndex + 1)
    }
  }
  return result
}

function splitMultiLetterVars(formula: string): string {
  let result = ""
  let i = 0
  let inQuote = false
  
  while (i < formula.length) {
    const char = formula[i]
    if (char === '"') {
      inQuote = !inQuote
      result += char
      i++
      continue
    }
    
    if (inQuote) {
      result += char
      i++
      continue
    }
    
    const match = formula.substring(i).match(/^[a-zA-Z]+/)
    if (match) {
      const word = match[0]
      if (TYPST_MATH_KEYWORDS.has(word)) {
        result += word
      } else {
        if (word.length > 1) {
          result += word.split("").join(" ")
        } else {
          result += word
        }
      }
      i += word.length
    } else {
      result += char
      i++
    }
  }
  return result
}

export function convertLatexToTypstMath(formula: string): string {
  let result = formula
  // Unescape markdown-escaped math characters
  result = result
    .replace(/\\_/g, "_")
    .replace(/\\\{/g, "{")
    .replace(/\\\}/g, "}")
    .replace(/\\\^/g, "^")

  // Convert escaped LaTeX commands to standard LaTeX commands
  result = result.replace(/\\\\([a-zA-Z]+)/g, "\\$1")

  result = result
    .replace(/\\,/g, " ")
    .replace(/\\!/g, "")
    .replace(/\\:/g, " ")
    .replace(/\\;/g, " ")
    .replace(/\\ /g, " ")
    .replace(/\\\\/g, " \\ ")

  result = convertFractions(result)
  result = convertSubSups(result)
  result = convertSqrt(result)
  result = convertTextAndMathrm(result)
  result = convertFontCommands(result)
  result = convertAccents(result)

  result = result.replace(/\\([a-zA-Z]+)/g, (_, cmd) => {
    if (cmd in LATEX_COMMAND_MAP) {
      return LATEX_COMMAND_MAP[cmd]
    }
    return cmd
  })

  result = splitMultiLetterVars(result)

  return result
}
