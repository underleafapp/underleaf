import { serializeLatex, type LatexExport, type LatexInput } from "./serialize"

export type Node = Record<string, unknown>

let counter = 0
export const text = (value: string, marks: Record<string, unknown> = {}): Node => ({ text: value, ...marks })
export const p = (...children: unknown[]): Node => ({ id: `p${++counter}`, type: "p", children })
export const heading = (level: number, value: string, id = `h${++counter}`): Node => ({ id, type: `h${level}`, children: [text(value)] })
export const math = (tex: string): Node => ({ id: `m${++counter}`, type: "inline_equation", texExpression: tex, children: [text("")] })
export const equation = (tex: string, id = `e${++counter}`): Node => ({ id, type: "equation", texExpression: tex, children: [text("")] })
export const ref = (target: string, form?: string): Node => ({ id: `r${++counter}`, type: "ref", target, ...(form ? { form } : {}), children: [text("")] })
export const cite = (keys: string[], extra: Node = {}): Node => ({ id: `c${++counter}`, type: "cite", keys, children: [text("")], ...extra })
export const item = (value: string, style: string, indent: number, extra: Node = {}): Node => ({ id: `i${++counter}`, type: "p", listStyleType: style, indent, children: [text(value)], ...extra })
export const cell = (kind: "th" | "td", value: string, extra: Node = {}, align?: string): Node => ({ id: `t${++counter}`, type: kind, ...extra, children: [{ id: `tp${++counter}`, type: "p", ...(align ? { align } : {}), children: [text(value)] }] })
export const row = (...cells: Node[]): Node => ({ id: `tr${++counter}`, type: "tr", children: cells })
export const table = (rows: Node[], extra: Node = {}): Node => ({ id: `tb${++counter}`, type: "table", children: rows, ...extra })
export const code = (lines: string[], lang?: string): Node => ({
  id: `cb${++counter}`, type: "code_block", ...(lang ? { lang } : {}),
  children: lines.map((line) => ({ id: `cl${++counter}`, type: "code_line", children: [text(line)] })),
})
export const theorem = (kind: string, body: string, extra: Node = {}): Node => ({ id: `th${++counter}`, type: "theorem", kind, ...extra, children: [p(text(body))] })
export const bibliography = (entries: unknown[], extra: Node = {}): Node => ({ id: "bibliography", type: "bibliography", entries, children: [text("")], ...extra })

export const ENTRY = { key: "knuth1984", type: "book", title: "The TeXbook", authors: ["Knuth, Donald E."], year: 1984, publisher: "Addison-Wesley" }

export function latex(content: unknown[], publishing: Record<string, unknown> = {}, extra: Partial<LatexInput> = {}): LatexExport {
  return serializeLatex({ title: "Test", content, publishing: publishing as LatexInput["publishing"], ...extra })
}

/** The body between `\begin{document}` and `\end{document}`. */
export function body(result: LatexExport): string {
  return result.tex.split("\\begin{document}")[1]!.split("\\end{document}")[0]!
}

/** Text inside verbatim-like environments is data, not TeX. */
export function withoutVerbatim(tex: string): string {
  return tex.replace(/\\begin\{(lstlisting|verbatim)\}(\[[^\]\n]*\])?\n[\s\S]*?\n\\end\{\1\}/g, "")
}

/**
 * A cheap structural check on generated TeX: braces balance (ignoring escaped ones and comments)
 * and every `\begin{x}` has its `\end{x}` in order.
 */
export function expectWellFormed(source: string): void {
  const tex = withoutVerbatim(source)
  const stack: string[] = []
  let depth = 0
  for (const line of tex.split("\n")) {
    const code = line.replace(/\\[\\{}%$&#_^~]/g, "").replace(/(?<!\\)%.*$/, "")
    for (const char of code) {
      if (char === "{") depth += 1
      if (char === "}") depth -= 1
      if (depth < 0) throw new Error(`unmatched } in: ${line}`)
    }
    for (const match of code.matchAll(/\\(begin|end)\{([A-Za-z*]+)\}/g)) {
      if (match[1] === "begin") stack.push(match[2]!)
      else if (stack.pop() !== match[2]) throw new Error(`mismatched \\end{${match[2]}} in: ${line}`)
    }
  }
  if (depth !== 0) throw new Error(`unbalanced braces (${depth})`)
  if (stack.length > 0) throw new Error(`unclosed environments: ${stack.join(", ")}`)
}
