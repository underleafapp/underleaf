import { LatexContext, isRec, type Rec } from "./context"

/** Underleaf code-block language ids to the language names the `listings` package ships. */
const LISTINGS_LANGUAGE: Readonly<Record<string, string>> = {
  python: "Python", py: "Python", java: "Java", c: "C", cpp: "C++", "c++": "C++", sql: "SQL", html: "HTML", xml: "XML",
  tex: "TeX", latex: "TeX", matlab: "Matlab", r: "R", ruby: "Ruby", perl: "Perl", haskell: "Haskell", bash: "bash", sh: "bash",
  shell: "bash", javascript: "JavaScript", js: "JavaScript", lisp: "Lisp", fortran: "Fortran", pascal: "Pascal", ocaml: "[Objective]Caml",
}

function lineText(node: unknown): string {
  if (!isRec(node)) return ""
  if (typeof node.text === "string") return node.text
  return Array.isArray(node.children) ? node.children.map(lineText).join("") : ""
}

/**
 * A code block as `lstlisting` (it wraps long lines and knows the language), or
 * as `verbatim` when the code has characters outside ASCII, which `listings`
 * cannot read under pdflatex. Both end at a fixed `\end{...}` line, so that
 * exact text inside the code is broken up rather than allowed to close the block.
 */
export function codeBlock(ctx: LatexContext, node: Rec): string {
  const lines = (Array.isArray(node.children) ? node.children : []).map(lineText)
  const source = lines.length > 0 ? lines : [""]
  const wide = source.some((line) => /[^\u0000-\u007f]/.test(line))
  const environment = wide ? "verbatim" : "lstlisting"
  const closing = new RegExp(`\\\\end\\s*\\{${environment}\\}`, "g")
  let hazard = false
  const safe = source.map((line) => line.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").replace(/\r/g, "").replace(closing, () => { hazard = true; return `\\end{${environment} }` }))
  if (hazard) ctx.warn("latex-code-terminator", `A code block contains the text \\end{${environment}}; a space was inserted so it does not end the block early.`, typeof node.id === "string" ? node.id : undefined, "info")
  if (wide) ctx.warn("latex-code-unicode", "A code block has non-ASCII characters and is written as verbatim without syntax options; pdflatex may still reject characters it has no definition for.", typeof node.id === "string" ? node.id : undefined, "info")
  if (!wide) ctx.use("listings")
  const language = typeof node.lang === "string" ? LISTINGS_LANGUAGE[node.lang.toLowerCase()] : undefined
  const options = !wide && language ? `[language=${language}]` : ""
  return `\\begin{${environment}}${options}\n${safe.join("\n")}\n\\end{${environment}}`
}
