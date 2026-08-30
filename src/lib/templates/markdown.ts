import { marked, type Token, type Tokens } from "marked"
import { tex2typst } from "tex2typst"
import { escapeTypst as escapeTypstBase, sanitizeTypstText } from "./escape-typst"

// Alphanumeric sentinels survive Markdown tokenization and Typst escaping.
// NUL sentinels are tempting here, but Typst correctly rejects them if one
// reaches the final source after a malformed token is processed.
const UL_START = "UNDERLEAFULSTART"
const UL_END = "UNDERLEAFULEND"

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
  return escapeTypstBase(decodeHtmlEntities(text))
}

function escapeTypstString(text: string): string {
  return decodeHtmlEntities(text)
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
}

function protectMath(md: string): { text: string; mathBlocks: string[]; displayMathBlocks: string[] } {
  const mathBlocks: string[] = []
  const displayMathBlocks: string[] = []
  const codeBlocks: string[] = []
  const inlineCodes: string[] = []

  // 1. Protect fenced code blocks (```...```)
  let text = md.replace(/```[\s\S]*?```/g, (match) => {
    const idx = codeBlocks.length
    codeBlocks.push(match)
    return `UNDERLEAFCODE${idx}END`
  })

  // 2. Protect inline code (`...`)
  text = text.replace(/`[^`\n]+`/g, (match) => {
    const idx = inlineCodes.length
    inlineCodes.push(match)
    return `UNDERLEAFICODE${idx}END`
  })

  // 3. Match display math: $$...$$ or \[...\]
  text = text.replace(/\$\$([\s\S]+?)\$\$/g, (_, m: string) => {
    const idx = displayMathBlocks.length
    displayMathBlocks.push(m)
    return `UNDERLEAFDMATHIDX${idx}END`
  })
  text = text.replace(/\\\[([\s\S]+?)\\\]/g, (_, m: string) => {
    const idx = displayMathBlocks.length
    displayMathBlocks.push(m)
    return `UNDERLEAFDMATHIDX${idx}END`
  })

  // 4. Match inline math: \(...\) or $math$ (ensuring no leading/trailing whitespace, no newlines)
  text = text.replace(/\\\(([\s\S]+?)\\\)/g, (_, m: string) => {
    const idx = mathBlocks.length
    mathBlocks.push(m)
    return `UNDERLEAFMATHIDX${idx}END`
  })
  text = text.replace(/(?<!\\)\$(?!\s)([^$\n]+?)(?<!\s)\$(?!\d)/g, (match: string, m: string) => {
    // A dollar amount such as "$50 and the discount is $20" has the same
    // delimiter shape as inline math. Treat a digit-led span containing
    // whitespace as prose; compact expressions such as "$2x$" remain math.
    if (/^\d/.test(m) && /\s/.test(m)) return match
    // A second amount may otherwise be consumed as the closing delimiter of
    // the first one. Leave the span alone when another dollar-prefixed number
    // occurs inside it.
    if (/\$\s*\d/.test(m)) return match
    const idx = mathBlocks.length
    mathBlocks.push(m)
    return `UNDERLEAFMATHIDX${idx}END`
  })

  // 5. Restore inline code and code blocks into the text for marked to process
  text = text.replace(/UNDERLEAFICODE(\d+)END/g, (_, idx) => inlineCodes[Number(idx)] ?? "")
  text = text.replace(/UNDERLEAFCODE(\d+)END/g, (_, idx) => codeBlocks[Number(idx)] ?? "")

  return { text, mathBlocks, displayMathBlocks }
}

function restoreMath(typst: string, mathBlocks: string[], displayMathBlocks: string[]): string {
  let result = typst
  result = result.replace(/UNDERLEAFDMATHIDX(\d+)END/g, (_, idx) => {
    const original = displayMathBlocks[Number(idx)]
    if (original === undefined) return ""
    const converted = convertLatexToTypstMath(original)
    return `$\n${converted}\n$`
  })
  result = result.replace(/UNDERLEAFMATHIDX(\d+)END/g, (_, idx) => {
    const original = mathBlocks[Number(idx)]
    if (original === undefined) return ""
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
      const rendered = renderMarkdownList(token as Tokens.List, 0)
      return rendered ? `${rendered}\n\n` : ""
    }
    case "blockquote": {
      const bq = token as Tokens.Blockquote
      const content = bq.tokens.map(renderBlock).join("").trim()
      return `#block(fill: luma(245), inset: 8pt, width: 100%)[\n${content}\n]\n\n`
    }
    case "hr":
      return "#v(0.5em)\n#line(length: 100%)\n#v(0.5em)\n\n"
    case "table": {
      const table = token as Tokens.Table
      const cell = (c: Tokens.TableCell) => renderInline(c.tokens).trim()
      const headerCells = table.header.map(cell)
      if (headerCells.length === 0) return ""
      const colSpec = Array.from({ length: headerCells.length }, () => "auto").join(", ")
      const aligns = table.align.map((a) => a ?? "auto").join(", ")
      const lines: string[] = []
      lines.push(`#table(`)
      lines.push(`  columns: (${colSpec}),`)
      lines.push(`  align: (${aligns}),`)
      lines.push(`  table.header(${headerCells.map((c) => `[*${c}*]`).join(", ")}),`)
      for (const row of table.rows) {
        const cells = row.map(cell)
        lines.push(`  ${cells.map((c) => `[${c}]`).join(", ")},`)
      }
      lines.push(`)`)
      return `${lines.join("\n")}\n\n`
    }
    case "space":
      return ""
    default:
      return ""
  }
}

function renderMarkdownList(list: Tokens.List, depth: number): string {
  const marker = list.ordered ? "+ " : "- "
  const indent = "  ".repeat(depth)
  const bodyIndent = "  ".repeat(depth + 1)
  const lines: string[] = []
  for (const item of list.items) {
    const itemTokens =
      item.tokens && item.tokens.length > 0
        ? item.tokens
        : [{ type: "text", text: item.text } as Token]
    lines.push(...renderMarkdownListItem(itemTokens, marker, depth, indent, bodyIndent))
  }
  return lines.join("\n")
}

function renderMarkdownListItem(
  itemTokens: Token[],
  marker: string,
  depth: number,
  indent: string,
  bodyIndent: string,
): string[] {
  const lines: string[] = []
  let first = true
  for (const token of itemTokens) {
    if (token.type === "list") {
      const nested = renderMarkdownList(token as Tokens.List, depth + 1)
      if (!nested) continue
      if (first) {
        lines.push(indent + marker.trimEnd())
        first = false
      }
      lines.push(nested)
      continue
    }
    if (token.type === "space") {
      lines.push("")
      continue
    }
    if (token.type === "paragraph") {
      const content = renderInline((token as Tokens.Paragraph).tokens).trim()
      if (!content) continue
      lines.push(first ? `${indent}${marker}${content}` : `${bodyIndent}${content}`)
      first = false
      continue
    }
    if (token.type === "code") {
      const code = token as Tokens.Code
      const lang = code.lang || "text"
      const text = code.text.replace(/^\n+|\n+$/g, "")
      lines.push(`${bodyIndent}\`\`\`${lang}`)
      for (const line of text.split("\n")) lines.push(bodyIndent + line)
      lines.push(`${bodyIndent}\`\`\``)
      first = false
      continue
    }
    if (token.type === "blockquote" || token.type === "hr" || token.type === "table" || token.type === "heading") {
      const rendered = renderBlock(token).trim()
      if (!rendered) continue
      if (!first && lines[lines.length - 1] !== "") lines.push("")
      lines.push(...rendered.split("\n").map((line) => `${bodyIndent}${line}`))
      first = false
      continue
    }
    const content = renderInlineToken(token).trim()
    if (!content) continue
    lines.push(first ? `${indent}${marker}${content}` : `${bodyIndent}${content}`)
    first = false
  }
  if (first) lines.push(indent + marker.trimEnd())
  return lines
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

export function renderMarkdownInline(md: string): string {
  if (!md || !md.trim()) return ""
  const { text, mathBlocks, displayMathBlocks } = protectMath(md)
  const text2 = text
    .replace(/<u>/g, UL_START)
    .replace(/<\/u>/g, UL_END)
  const tokens = marked.lexer(text2)
  let rendered = ""
  for (const token of tokens) {
    if (token.type === "paragraph") {
      rendered += renderInline((token as Tokens.Paragraph).tokens)
    } else if (token.type === "text") {
      rendered += renderInlineToken(token)
    } else if ((token as any).tokens) {
      rendered += renderInline((token as any).tokens)
    } else {
      rendered += renderInlineToken(token)
    }
  }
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
  "varepsilon", "vartheta", "varpi", "varrho", "varsigma", "varphi",
  "Gamma", "Delta", "Theta", "Lambda", "Xi", "Pi", "Sigma", "Upsilon", "Phi", "Psi", "Omega",
  "sin", "cos", "tan", "csc", "sec", "cot", "sinh", "cosh", "tanh", "log", "ln", "lim", "max", "min", "det", "exp", "arcsin", "arccos", "arctan",
  "sum", "product", "coprod", "integral", "dif", "diff", "mod", "to", "in", "subset", "superset", "exists", "forall", "not", "and", "or", "xor", "times", "div", "approx", "ast", "star", "dagger", "ddagger", "bullet", "circ", "circle", "dot", "hat", "tilde", "bar", "vec", "arr", "align", "bold", "italic", "upright", "bb", "cal", "frak", "mono", "sans", "serif", "sqrt", "frac", "abs", "floor", "ceil", "round", "norm", "tr", "diag", "grad", "rot", "curl", "Re", "Im", "infinity", "plusminus", "pm", "mp", "hbar", "nabla", "partial", "quad", "wide", "limit", "limits", "eq", "neq", "gt", "lt", "gte", "lte",
  "pr", "Pr", "arg", "deg", "degree", "dim", "hom", "ker", "lg", "glb", "lub", "injlim", "projlim", "varinjlim", "varprojlim", "equiv", "top", "bottom",
  "binom", "root", "ddot", "cancel", "bbox", "box", "cases", "mat", "align", "op", "arrow", "macron",
])

const LATEX_COMMAND_MAP: Record<string, string> = {
  "alpha": "alpha",
  "beta": "beta",
  "gamma": "gamma",
  "delta": "delta",
  "epsilon": "epsilon",
  "varepsilon": "epsilon.alt",
  "zeta": "zeta",
  "eta": "eta",
  "theta": "theta",
  "vartheta": "theta.alt",
  "iota": "iota",
  "kappa": "kappa",
  "lambda": "lambda",
  "mu": "mu",
  "nu": "nu",
  "xi": "xi",
  "pi": "pi",
  "varpi": "pi.alt",
  "rho": "rho",
  "varrho": "rho.alt",
  "sigma": "sigma",
  "varsigma": "sigma.alt",
  "tau": "tau",
  "upsilon": "upsilon",
  "phi": "phi",
  "varphi": "phi.alt",
  "chi": "chi",
  "psi": "psi",
  "omega": "omega",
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
  "nexists": "exists.not",
  "neg": "not",
  "lnot": "not",
  "land": "and",
  "wedge": "and",
  "lor": "or",
  "vee": "or",
  "cap": "sect",
  "cup": "union",
  "sqcap": "sqcap",
  "sqcup": "sqcup",
  "in": "in",
  "notin": "in.not",
  "ni": "ni",
  "subset": "subset",
  "subseteq": "subset.eq",
  "supset": "supset",
  "supseteq": "supset.eq",
  "subsetneq": "subset.ne",
  "supsetneq": "supset.ne",
  "nsubseteq": "subset.eq.not",
  "nsupseteq": "supset.eq.not",
  "emptyset": "emptyset",
  "varnothing": "emptyset",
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
  "ell": "ell",
  "imath": "dotless.i",
  "jmath": "dotless.j",
  "Re": "Re",
  "Im": "Im",
  "wp": "wp",
  "aleph": "aleph",
  "beth": "beth",
  "gimel": "gimel",
  "daleth": "daleth",
  "prime": "prime",
  "backprime": "backprime",
  "top": "top",
  "bot": "bot",
  "angle": "angle",
  "measuredangle": "angle",
  "sphericalangle": "angle",
  "triangle": "triangle",
  "square": "square",
  "lozenge": "lozenge",
  "clubsuit": "clubsuit",
  "diamondsuit": "diamondsuit",
  "heartsuit": "heartsuit",
  "spadesuit": "spadesuit",
  "flat": "flat",
  "natural": "natural",
  "sharp": "sharp",
  "colon": ":",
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
  "mapsto": "|->",
  "longmapsto": "|->",
  "nearrow": "arrow(upperright)",
  "searrow": "arrow(lowerright)",
  "nwarrow": "arrow(upperleft)",
  "swarrow": "arrow(lowerleft)",
  "uparrow": "arrow(up)",
  "downarrow": "arrow(down)",
  "updownarrow": "arrow(up-down)",
  "Uparrow": "arrow(up.double)",
  "Downarrow": "arrow(down.double)",
  "Updownarrow": "arrow(up-down.double)",
  "prec": "prec",
  "succ": "succ",
  "preceq": "prec.eq",
  "succeq": "succ.eq",
  "ll": "ll",
  "gg": "gg",
  "lll": "lll",
  "ggg": "ggg",
  "doteq": "doteq",
  "therefore": "therefore",
  "because": "because",
  "models": "models",
  "vdash": "vdash",
  "dashv": "dashv",
  "parallel": "parallel",
  "perp": "perp",
  "mid": "mid",
  "smile": "smile",
  "frown": "frown",
  "bowtie": "bowtie",
  "Join": "Join",
  "oplus": "oplus",
  "ominus": "ominus",
  "otimes": "otimes",
  "oslash": "oslash",
  "odot": "odot",
  "bigoplus": "bigplus",
  "bigotimes": "bigtimes",
  "bigodot": "bigodot",
  "amalg": "amalg",
  "uplus": "uplus",
  "sqsubset": "sqsubset",
  "sqsupset": "sqsupset",
  "sqsubseteq": "sqsubset.eq",
  "sqsupseteq": "sqsupset.eq",
  "triangleleft": "triangle.left",
  "triangleright": "triangle.right",
  "triangledown": "triangle.down",
  "vartriangle": "triangle",
  "blacktriangle": "triangle.filled",
  "blacktriangledown": "triangle.down.filled",
  "blacktriangleleft": "triangle.left.filled",
  "blacktriangleright": "triangle.right.filled",
  "ldots": "...",
  "cdots": "dots.c",
  "vdots": "dots.v",
  "ddots": "dots.diag",
  "aligned": "aligned",
  "quad": " quad ",
  "qquad": " wide ",
  "textampersand": "&",
  "backslash": "\\",
}

const MATH_FUNCTIONS = ["sin", "cos", "tan", "csc", "sec", "cot", "sinh", "cosh", "tanh", "log", "ln", "lim", "max", "min", "det", "exp", "arcsin", "arccos", "arctan", "arg", "deg", "dim", "hom", "ker", "lg", "glb", "lub", "pr", "Pr", "injlim", "projlim", "varinjlim", "varprojlim"]
for (const fn of MATH_FUNCTIONS) {
  LATEX_COMMAND_MAP[fn] = fn
}

function extractWordsFromValues(map: Record<string, string>): string[] {
  const words = new Set<string>()
  for (const val of Object.values(map)) {
    for (const part of val.split(/[^a-zA-Z]/)) {
      if (part.length >= 2) words.add(part)
    }
  }
  return [...words]
}
for (const w of extractWordsFromValues(LATEX_COMMAND_MAP)) {
  TYPST_MATH_KEYWORDS.add(w)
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

function parseLatexArg(str: string, startIndex: number): { content: string; endIndex: number } | null {
  let i = startIndex
  while (i < str.length && /\s/.test(str[i])) i++
  if (i >= str.length) return null
  if (str[i] === "{") {
    return parseBraceGroup(str, i)
  }
  if (str[i] === "\\") {
    const cmdMatch = str.substring(i).match(/^\\[a-zA-Z]+/)
    if (cmdMatch) {
      return { content: cmdMatch[0], endIndex: i + cmdMatch[0].length - 1 }
    }
    if (i + 1 < str.length) {
      return { content: str.substring(i, i + 2), endIndex: i + 1 }
    }
  }
  return { content: str[i], endIndex: i }
}

function convertFractions(str: string): string {
  let result = str
  let index: number
  while ((index = result.indexOf("\\frac")) !== -1) {
    const startOfArg1 = index + 5
    const group1 = parseLatexArg(result, startOfArg1)
    if (!group1) {
      result = result.substring(0, index) + "frac" + result.substring(index + 5)
      continue
    }
    const group2 = parseLatexArg(result, group1.endIndex + 1)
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
    const afterCmd = index + 5
    let rootIndex: string | null = null
    let radicandStart = afterCmd
    if (afterCmd < result.length && result[afterCmd] === "[") {
      const bracketEnd = result.indexOf("]", afterCmd + 1)
      if (bracketEnd !== -1) {
        rootIndex = convertSqrt(result.substring(afterCmd + 1, bracketEnd))
        radicandStart = bracketEnd + 1
      }
    }
    const group = parseBraceGroup(result, radicandStart)
    if (!group) {
      if (rootIndex !== null) {
        result = result.substring(0, index) + `root(${rootIndex}, ` + result.substring(radicandStart)
      } else {
        result = result.substring(0, index) + "sqrt" + result.substring(index + 5)
      }
      continue
    }
    const content = convertSqrt(group.content)
    if (rootIndex !== null) {
      result = result.substring(0, index) + `root(${rootIndex}, ${content})` + result.substring(group.endIndex + 1)
    } else {
      result = result.substring(0, index) + `sqrt(${content})` + result.substring(group.endIndex + 1)
    }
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
  const accents: Record<string, string> = {
    "\\bar": "bar",
    "\\hat": "hat",
    "\\tilde": "tilde",
    "\\vec": "arrow",
    "\\dot": "dot",
    "\\ddot": "ddot",
  }
  for (const [acc, typstFunc] of Object.entries(accents)) {
    let index: number
    while ((index = result.indexOf(acc)) !== -1) {
      const group = parseBraceGroup(result, index + acc.length)
      if (!group) {
        let after = index + acc.length
        while (after < result.length && result[after] === " ") after++
        if (after < result.length && /[a-zA-Z]/.test(result[after])) {
          result = result.substring(0, index) + `${typstFunc}(${result[after]})` + result.substring(after + 1)
        } else {
          result = result.substring(0, index) + typstFunc + result.substring(index + acc.length)
        }
        continue
      }
      const content = convertAccents(group.content)
      result = result.substring(0, index) + `${typstFunc}(${content})` + result.substring(group.endIndex + 1)
    }
  }
  return result
}

function splitMultiLetterVars(formula: string, preserveAdjacentPairs = false): string {
  let result = ""
  let i = 0
  let inQuote = false
  const functionParenStack: boolean[] = []

  while (i < formula.length) {
    const char = formula[i]
    // Escaped quote inside a \text{...} string: emit both chars verbatim so
    // the `"` of `\"` doesn't toggle the in-quote state and split words
    // like "hi" into "h i".
    if (char === "\\" && formula[i + 1] === '"') {
      result += '\\"'
      i += 2
      continue
    }
    if (char === '"') {
      inQuote = !inQuote
      result += char
      i++
      continue
    }

    if (char === "(") {
      // Function arguments are semantic strings/expressions in the Typst
      // output we generate (`bold(xyz)`, `arrow(AB)`, `op("cost")`). Do not
      // turn their contents into a sequence of independent variables.
      const functionName = result.match(/([a-zA-Z]+)$/)?.[1]
      functionParenStack.push(Boolean(functionName && TYPST_MATH_KEYWORDS.has(functionName)))
      result += char
      i++
      continue
    }

    if (char === ")" && functionParenStack.length > 0) {
      functionParenStack.pop()
      result += char
      i++
      continue
    }

    if (functionParenStack.includes(true)) {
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
        // Runs of 3+ letters read as squashed words ("abc") and get spaced
        // out. Two-letter runs are kept when the formula carried authored-
        // math metadata (\tag/\label) — e.g. `mc^2` stays intact — and are
        // letter-spaced otherwise ("mc" → "m c").
        if (word.length > 2 || (word.length > 1 && !preserveAdjacentPairs)) {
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

const STRIP_COMMANDS = [
  "\\displaystyle", "\\textstyle", "\\scriptstyle", "\\scriptscriptstyle",
  "\\limits", "\\nolimits", "\\relax",
  "\\big", "\\Big", "\\bigg", "\\Bigg",
  "\\bigl", "\\Bigl", "\\biggl", "\\Biggl",
  "\\bigr", "\\Bigr", "\\biggr", "\\Biggr",
  "\\bigm", "\\Bigm", "\\biggm", "\\Biggm",
  "\\bigll", "\\Bigll", "\\biggl", "\\Biggl",
]

function stripCommands(str: string): string {
  let result = str
  for (const cmd of STRIP_COMMANDS) {
    result = result.replace(new RegExp(cmd.replace(/\\/g, "\\\\"), "g"), "")
  }
  result = result.replace(/\\left\b/g, "").replace(/\\right\b/g, "")
  return result
}

function convertBinom(str: string): string {
  let result = str
  let index: number
  while ((index = result.indexOf("\\binom")) !== -1) {
    const group1 = parseBraceGroup(result, index + 6)
    if (!group1) {
      result = result.substring(0, index) + "binom" + result.substring(index + 6)
      continue
    }
    const group2 = parseBraceGroup(result, group1.endIndex + 1)
    if (!group2) {
      result = result.substring(0, index) + "binom" + result.substring(index + 6)
      continue
    }
    const a = convertBinom(group1.content)
    const b = convertBinom(group2.content)
    result = result.substring(0, index) + `binom(${a}, ${b})` + result.substring(group2.endIndex + 1)
  }
  return result
}

function convertOverset(str: string): string {
  let result = str
  const patterns = ["\\overset", "\\underset"]
  for (const pat of patterns) {
    let index: number
    while ((index = result.indexOf(pat)) !== -1) {
      const group1 = parseBraceGroup(result, index + pat.length)
      if (!group1) {
        result = result.substring(0, index) + result.substring(index + pat.length)
        continue
      }
      const group2 = parseBraceGroup(result, group1.endIndex + 1)
      if (!group2) {
        result = result.substring(0, index) + result.substring(index + pat.length)
        continue
      }
      const top = convertOverset(group1.content)
      const base = convertOverset(group2.content)
      const typstFn = pat === "\\overset" ? "top" : "bottom"
      result = result.substring(0, index) + `${typstFn}(${base}, ${top})` + result.substring(group2.endIndex + 1)
    }
  }
  return result
}

function convertMod(str: string): string {
  let result = str
  let index: number

  while ((index = result.indexOf("\\pmod")) !== -1) {
    const group = parseBraceGroup(result, index + 5)
    if (!group) {
      result = result.replace("\\pmod", "mod")
      continue
    }
    const content = convertMod(group.content)
    result = result.substring(0, index) + `mod(${content})` + result.substring(group.endIndex + 1)
  }

  while ((index = result.indexOf("\\bmod")) !== -1) {
    result = result.substring(0, index) + " mod " + result.substring(index + 5)
  }

  while ((index = result.indexOf("\\mod")) !== -1) {
    const group = parseBraceGroup(result, index + 4)
    if (!group) {
      result = result.replace("\\mod", "mod")
      continue
    }
    const content = convertMod(group.content)
    result = result.substring(0, index) + ` mod ${content}` + result.substring(group.endIndex + 1)
  }

  return result
}

function convertBoxed(str: string): string {
  let result = str
  let index: number
  while ((index = result.indexOf("\\boxed")) !== -1) {
    const group = parseBraceGroup(result, index + 6)
    if (!group) {
      result = result.substring(0, index) + "box" + result.substring(index + 6)
      continue
    }
    const content = convertBoxed(group.content)
    result = result.substring(0, index) + `box(${content})` + result.substring(group.endIndex + 1)
  }
  return result
}

function convertOperatorName(str: string): string {
  let result = str
  let index: number
  while ((index = result.indexOf("\\operatorname")) !== -1) {
    const group = parseBraceGroup(result, index + 13)
    if (!group) {
      result = result.substring(0, index) + result.substring(index + 13)
      continue
    }
    const name = group.content.trim()
    result = result.substring(0, index) + `op("${name.replace(/"/g, '\\"')}")` + result.substring(group.endIndex + 1)
  }
  return result
}

const ENV_MAP: Record<string, string> = {
  "cases": "cases",
  "matrix": "mat",
  "pmatrix": "mat",
  "bmatrix": "mat",
  "Bmatrix": "mat",
  "vmatrix": "mat",
  "Vmatrix": "mat",
  "smallmatrix": "mat",
  "aligned": "align",
  "split": "align",
  "gathered": "align",
  "array": "mat",
  "subarray": "mat",
  "align": "align",
  "align*": "align",
  "alignat": "align",
  "alignat*": "align",
  "flalign": "align",
  "flalign*": "align",
  "multline": "align",
  "multline*": "align",
}

function convertEnvironments(str: string): string {
  const envRegex = /\\begin\{([a-zA-Z*]+)\}([\s\S]*?)\\end\{\1\}/g
  return str.replace(envRegex, (fullMatch, envName, body) => {
    const typstName = ENV_MAP[envName]
    if (!typstName) return fullMatch

    if (envName === "cases") {
      const rows = body
        .split(/\\\\/)
        .map((row: string) => row.trim())
        .filter(Boolean)
        .map((row: string) => {
          const parts = row.split("&").map((p: string) => convertLatexToTypstMathLegacy(p.trim()))
          if (parts.length >= 2) {
            return `${parts[0]}, ${parts[1]}`
          }
          return parts[0] || ""
        })
        .join(", ")
      return `cases(${rows})`
    } else if (envName === "matrix" || envName === "pmatrix" || envName === "bmatrix" || envName === "Bmatrix" || envName === "vmatrix" || envName === "Vmatrix" || envName === "smallmatrix" || envName === "array") {
      const rows = body
        .split(/\\\\/)
        .map((row: string) => row.trim())
        .filter(Boolean)
        .map((row: string) => {
          const cells = row.split("&").map((c: string) => convertLatexToTypstMathLegacy(c.trim()))
          return `(${cells.join(", ")})`
        })
        .join(", ")
      return `mat(${rows})`
    } else {
      const rows = body
        .split(/\\\\/)
        .map((row: string) => row.trim())
        .filter(Boolean)
        .map((row: string) => {
          const cells = row.split("&").map((c: string) => convertLatexToTypstMathLegacy(c.trim()))
          return cells.join(" & ")
        })
        .join(" \\\\ ")
      return `align(${rows})`
    }
  })
}

function convertTag(str: string): string {
  return str
    .replace(/\\tag\{[^}]*\}/g, "")
    .replace(/\\label\{[^}]*\}/g, "")
    .replace(/\\ref\{[^}]*\}/g, "")
    .replace(/ {2,}/g, " ")
}

interface MacroDef {
  body: string
  arity: number
  /** LaTeX optional-arg default for #1 (`\newcommand{\x}[1][def]{...}`). */
  optionalDefault?: string
}

/** Pull `\newcommand`/`\renewcommand` definitions out of the formula,
 * recording each macro body so later use sites can be expanded. */
function collectMacroDefs(str: string): { macros: Map<string, MacroDef>; result: string } {
  const macros = new Map<string, MacroDef>()
  let result = str
  const defRe = /\\(?:newcommand|renewcommand)\*?/
  while (true) {
    const match = defRe.exec(result)
    if (!match) break
    const start = match.index
    const afterCmd = start + match[0].length
    const nameGroup = parseBraceGroup(result, afterCmd)
    if (!nameGroup || !/^\\[a-zA-Z]+$/.test(nameGroup.content.trim())) {
      result = result.substring(0, start) + result.substring(afterCmd)
      continue
    }
    let pos = nameGroup.endIndex + 1
    let arity = 0
    if (result[pos] === "[") {
      const close = result.indexOf("]", pos + 1)
      if (close !== -1) {
        const parsed = Number.parseInt(result.substring(pos + 1, close), 10)
        arity = Number.isFinite(parsed) && parsed > 0 ? parsed : 0
        pos = close + 1
      }
    }
    // Optional default value for #1 (`\newcommand{\x}[1][def]{...}`)
    let optionalDefault: string | undefined
    if (arity >= 1 && result[pos] === "[") {
      const close = result.indexOf("]", pos + 1)
      if (close !== -1) {
        optionalDefault = result.substring(pos + 1, close)
        pos = close + 1
      }
    }
    const bodyGroup = parseBraceGroup(result, pos)
    if (!bodyGroup) {
      result = result.substring(0, start) + result.substring(afterCmd)
      continue
    }
    macros.set(nameGroup.content.trim(), { body: bodyGroup.content, arity, optionalDefault })
    result = result.substring(0, start) + result.substring(bodyGroup.endIndex + 1)
  }
  return { macros, result }
}

/** Replace every macro use site with its body (consuming arguments for
 * macros declared with an arity). */
function expandMacroUses(str: string, macros: Map<string, MacroDef>): { result: string; expanded: boolean } {
  if (macros.size === 0) return { result: str, expanded: false }
  let out = ""
  let i = 0
  let expanded = false
  while (i < str.length) {
    const char = str[i]
    if (char === "\\") {
      const command = /^\\([a-zA-Z]+)/.exec(str.substring(i))
      if (command) {
        const def = macros.get(`\\${command[1]}`)
        i += command[0].length
        if (!def) {
          out += command[0]
          continue
        }
        expanded = true
        const args: string[] = []
        for (let a = 0; a < def.arity; a++) {
          while (i < str.length && /\s/.test(str[i])) i++
          // #1 may be optional (`[1][default]`): it is passed as a bracket
          // group, and falls back to the declared default when absent.
          if (a === 0 && def.optionalDefault !== undefined) {
            if (str[i] === "[") {
              const close = str.indexOf("]", i + 1)
              if (close !== -1) {
                args.push(str.substring(i + 1, close))
                i = close + 1
                continue
              }
            }
            args.push(def.optionalDefault)
            continue
          }
          if (str[i] === "{") {
            const group = parseBraceGroup(str, i)
            if (!group) break
            args.push(group.content)
            i = group.endIndex + 1
          } else if (i < str.length) {
            args.push(str[i])
            i++
          }
        }
        out += def.body.replace(/#(\d+)/g, (_, n) => args[Number(n) - 1] ?? "")
        continue
      }
    }
    out += char
    i++
  }
  return { result: out, expanded }
}

function convertNewCommand(str: string): string {
  const { macros, result } = collectMacroDefs(str)
  let current = result.replace(/\\def\\[a-zA-Z]+\{[^}]*\}/g, "")
  // Iterate so macro bodies that reference other macros resolve too.
  for (let pass = 0; pass < 10; pass++) {
    const next = expandMacroUses(current, macros)
    current = next.result
    if (!next.expanded) break
  }
  return current
}

function convertCancel(str: string): string {
  let result = str
  const pats = ["\\cancel", "\\bcancel", "\\xcancel"]
  for (const pat of pats) {
    let index: number
    while ((index = result.indexOf(pat)) !== -1) {
      const group = parseBraceGroup(result, index + pat.length)
      if (!group) {
        result = result.substring(0, index) + result.substring(index + pat.length)
        continue
      }
      result = result.substring(0, index) + `cancel(${group.content})` + result.substring(group.endIndex + 1)
    }
  }
  return result
}

/**
 * The old converter is intentionally kept as a compatibility boundary. It
 * has a few Underleaf-specific policies (for example, `\\frac` is always
 * emitted as `frac(...)`, and unknown commands are split into variables) that
 * are not tex2typst defaults.
 */
function convertLatexToTypstMathLegacy(formula: string): string {
  let result = sanitizeTypstText(formula)
  // Unescape markdown-escaped math characters
  result = result
    .replace(/\\_/g, "_")
    .replace(/\\\{/g, "{")
    .replace(/\\\}/g, "}")
    .replace(/\\\^/g, "^")

  // Convert degree notations (e.g. ^\circ\text{C}, ^{\circ}\text{C}, ^\circ C, ^\circ, \degree)
  result = result
    .replace(/\^\{?\\circ\}?\\text\{C\}/gi, " degree \"C\"")
    .replace(/\^\{?\\circ\}?\\text\{F\}/gi, " degree \"F\"")
    .replace(/\^\{?\\circ\}?C/gi, " degree \"C\"")
    .replace(/\^\{?\\circ\}?F/gi, " degree \"F\"")
    .replace(/\^\{?\\circ\}?/gi, " degree ")
    .replace(/\\degree/gi, " degree ")

  // Convert escaped LaTeX commands to standard LaTeX commands
  result = result.replace(/\\\\([a-zA-Z]+)/g, "\\$1")

  result = result
    .replace(/\\,/g, " ")
    .replace(/\\:/g, " ")
    .replace(/\\;/g, " ")
    .replace(/\\ /g, " ")
    .replace(/\\\\/g, " \\ ")

  // Authored-math metadata (\tag/\label/\ref) marks the formula as hand-
  // written; its adjacent variable pairs are preserved verbatim.
  const hasTagMetadata = /\\(?:tag|label|ref)\{/.test(result)
  result = convertNewCommand(result)
  result = convertTag(result)
  result = convertEnvironments(result)
  result = stripCommands(result)
  result = convertFractions(result)
  result = convertSubSups(result)
  result = convertSqrt(result)
  result = convertBinom(result)
  result = convertOverset(result)
  result = convertMod(result)
  result = convertBoxed(result)
  result = convertCancel(result)
  result = convertOperatorName(result)
  result = convertTextAndMathrm(result)
  result = convertFontCommands(result)
  result = convertAccents(result)

  // Separate a command from a directly preceding letter/digit (e.g. `i\pi`)
  // so the converted token isn't merged into a multi-letter run (`ipi`) and
  // then wrongly split into `i p i`.
  result = result.replace(/([a-zA-Z0-9])(\\[a-zA-Z]+)/g, "$1 $2")

  result = result.replace(/\\([a-zA-Z]+)/g, (_, cmd) => {
    if (cmd in LATEX_COMMAND_MAP) {
      return LATEX_COMMAND_MAP[cmd]
    }
    return cmd
  })

  result = splitMultiLetterVars(result, hasTagMetadata)

  // Negative thin space (\!) is removed after splitting so adjacent
  // single-letter variables (e.g. `x\!y`) stay joined as `xy` instead of
  // being split into `x y` like a positive space would.
  result = result.replace(/\\!/g, "")

  // Ensure formula never starts with a bare ^ or _ which causes Typst "unexpected hat/underscore" errors
  const trimmed = result.trim()
  if (trimmed.startsWith("^circle") || trimmed.startsWith("^circ")) {
    result = "degree " + trimmed.replace(/^\^(circle|circ)\s*/, "")
  } else if (trimmed.startsWith("^") && trimmed.length > 1) {
    result = "\"\"" + trimmed
  } else if (trimmed.startsWith("_") && trimmed.length > 1) {
    result = "\"\"" + trimmed
  }

  // Math leading/trailing whitespace is insignificant; trimming also clears
  // the gap left after stripping \newcommand definitions (e.g. ` \R` → `bb(R)`).
  return result.trim()
}

const TEX2TYPST_OPTIONS = {
  // Match the historical Underleaf representation where possible. The
  // adapter below still falls back for syntax whose output is intentionally
  // different (fractions, compatibility shorthands, etc.).
  preferShorthands: false,
  fracToSlash: false,
  optimize: false,
} as const

/** Commands whose behavior is already defined by the compatibility converter. */
const LEGACY_COMMANDS = new Set([
  "newcommand",
  "renewcommand",
  "def",
  "degree",
  "frac",
  "sqrt",
  "text",
  "mathrm",
  "mathbf",
  "mathit",
  "mathcal",
  "mathbb",
  "mathfrak",
  "hat",
  "vec",
  "bar",
  "tilde",
  "dot",
  "ddot",
  "binom",
  "overset",
  "underset",
  "pmod",
  "bmod",
  "mod",
  "boxed",
  "cancel",
  "bcancel",
  "xcancel",
  "operatorname",
  "tag",
  "label",
  "ref",
  "begin",
  "end",
  "left",
  "right",
  ...STRIP_COMMANDS.map((command) => command.slice(1)),
])

for (const command of Object.keys(LATEX_COMMAND_MAP)) LEGACY_COMMANDS.add(command)

/**
 * Return true when the legacy converter has no command-specific behavior for
 * the input. This lets tex2typst provide support for new TeX commands while
 * preserving the exact output of the long-standing Underleaf cases.
 */
function hasUnsupportedLegacyCommand(formula: string): boolean {
  for (const match of formula.matchAll(/\\([a-zA-Z]+)/g)) {
    // A second slash in a TeX line break (`\\\\`) is not a command prefix.
    if (match.index !== undefined && match.index > 0 && formula[match.index - 1] === "\\") continue
    if (!LEGACY_COMMANDS.has(match[1])) return true
  }
  return false
}

function packageLeavesUnknownCommand(formula: string, packageResult: string): boolean {
  for (const match of formula.matchAll(/\\([a-zA-Z]+)/g)) {
    if (match.index !== undefined && match.index > 0 && formula[match.index - 1] === "\\") continue
    if (LEGACY_COMMANDS.has(match[1])) continue
    // tex2typst runs in non-strict mode and intentionally preserves unknown
    // commands as ordinary words. That is useful only when it actually
    // recognized the command; otherwise retain Underleaf's established
    // letter-by-letter fallback for malformed/unknown input.
    const escaped = match[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    if (new RegExp(`(?:^|\\s)${escaped}(?:\\s|$)`).test(packageResult)) return true
  }
  return false
}

function tryTex2Typst(formula: string): string | null {
  try {
    return tex2typst(formula, TEX2TYPST_OPTIONS).trim()
  } catch {
    // tex2typst is deliberately strict about malformed groups/environments;
    // the existing converter is intentionally total for document import.
    return null
  }
}

/**
 * Convert TeX math with tex2typst where it adds coverage, retaining the
 * historical converter for all existing syntax and malformed-input behavior.
 * The command check is the compatibility gate: tex2typst is only allowed to
 * handle syntax the old converter did not understand, and non-strict output
 * that merely preserves an unknown command is rejected.
 */
export function convertLatexToTypstMath(formula: string): string {
  const legacyResult = convertLatexToTypstMathLegacy(formula)
  if (!hasUnsupportedLegacyCommand(formula)) return legacyResult

  const packageResult = tryTex2Typst(formula)
  if (packageResult !== null && !packageLeavesUnknownCommand(formula, packageResult)) return packageResult
  return legacyResult
}
