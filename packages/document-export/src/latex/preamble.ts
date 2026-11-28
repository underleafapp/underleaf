import { PAGE_MARGIN_MM } from "@underleaf/document-core/publishing-templates"
import { THEOREM_COUNTERS, THEOREM_NAMES, type TheoremKind } from "@underleaf/document-core/theorem"
import { pdfString } from "./escape"
import { LatexContext } from "./context"
import { bibliographyStyle } from "./bibliography"

const PAPER: Readonly<Record<string, string>> = {
  a4: "a4paper", "us-letter": "letterpaper", legal: "legalpaper", a3: "a3paper", a5: "a5paper", b5: "b5paper",
}
const CLASS_POINT_SIZES = [10, 11, 12] as const
/** Counter shared by theorem, lemma, proposition and corollary, as in the PDF. */
const SHARED_THEOREM = "theorem"

function classOptions(ctx: LatexContext): string {
  const { publishing } = ctx.input
  const wanted = typeof publishing.fontSize === "number" ? publishing.fontSize : 11
  const size = CLASS_POINT_SIZES.reduce((best, candidate) => Math.abs(candidate - wanted) < Math.abs(best - wanted) ? candidate : best)
  if (size !== wanted) ctx.warn("latex-font-size", `Body size ${wanted}pt is not a standard LaTeX class size; ${size}pt was used.`, undefined, "info")
  return [`${size}pt`, ...(publishing.columns === 2 ? ["twocolumn"] : [])].join(",")
}

function theoremDefinitions(ctx: LatexContext): string[] {
  const kinds = new Set([...ctx.theoremKinds].filter((kind): kind is Exclude<TheoremKind, "proof"> => kind !== "proof"))
  if (kinds.size === 0) return []
  // Lemmas count with theorems, so the theorem environment must exist even when no theorem is written.
  if ([...kinds].some((kind) => THEOREM_COUNTERS[kind] === SHARED_THEOREM)) kinds.add("theorem")
  const lines: string[] = []
  const style = (name: string, group: ReadonlyArray<Exclude<TheoremKind, "proof">>) => {
    const used = group.filter((kind) => kinds.has(kind))
    if (used.length === 0) return
    lines.push(`\\theoremstyle{${name}}`)
    for (const kind of used) {
      const shared = kind !== SHARED_THEOREM && THEOREM_COUNTERS[kind] === SHARED_THEOREM
      lines.push(`\\newtheorem{${kind}}${shared ? `[${SHARED_THEOREM}]` : ""}{${THEOREM_NAMES[kind]}}`)
    }
  }
  style("plain", ["theorem", "lemma", "proposition", "corollary"])
  style("definition", ["definition", "example"])
  style("remark", ["remark"])
  return lines
}

function numberingCommands(ctx: LatexContext): string[] {
  const pattern = ctx.input.publishing.headingNumbering
  const counter = ctx.documentClass === "report" ? "chapter" : "section"
  if (pattern === "I" || pattern === "I.1") return [`\\renewcommand{\\the${counter}}{\\Roman{${counter}}}`]
  if (pattern === "a" || pattern === "a.1") return [`\\renewcommand{\\the${counter}}{\\alph{${counter}}}`]
  return []
}

/** Everything from `\documentclass` up to `\begin{document}`. */
export function buildPreamble(ctx: LatexContext): string {
  const { publishing, title } = ctx.input
  const used = ctx.packages
  const paper = PAPER[publishing.paperSize ?? "a4"]
  if (publishing.paperSize && !paper) ctx.warn("latex-paper-size", `Paper size "${publishing.paperSize}" has no LaTeX equivalent here; a4paper was used.`, undefined, "info")
  const margin = PAGE_MARGIN_MM[publishing.margin ?? "normal"]
  const lines = [
    `\\documentclass[${classOptions(ctx)}]{${ctx.documentClass}}`,
    "\\usepackage[T1]{fontenc}",
    "\\usepackage[utf8]{inputenc}",
    "\\usepackage{lmodern}",
    "\\usepackage{textcomp}",
    `\\usepackage[${paper ?? "a4paper"},margin=${margin}mm]{geometry}`,
    "\\usepackage{amsmath,amssymb,bm}",
  ]
  const optional: Array<[string, string]> = [
    ["amsthm", "\\usepackage{amsthm}"], ["graphicx", "\\usepackage{graphicx}"], ["booktabs", "\\usepackage{booktabs}"],
    ["listings", "\\usepackage{listings}"], ["ulem", "\\usepackage[normalem]{ulem}"], ["enumitem", "\\usepackage{enumitem}"],
    ["xcolor", "\\usepackage{xcolor}"], ["cancel", "\\usepackage{cancel}"], ["mathrsfs", "\\usepackage{mathrsfs}"], ["mhchem", "\\usepackage[version=4]{mhchem}"],
  ]
  for (const [name, line] of optional) if (used.has(name)) lines.push(line)
  if (used.has("underleaf-f-macro")) lines.push("\\providecommand{\\f}[2]{#1(#2)}")
  if (used.has("natbib")) lines.push(`\\usepackage[${bibliographyStyle(ctx.numbering.citationStyle).natbibOptions}]{natbib}`)
  lines.push("\\usepackage[hidelinks]{hyperref}")
  if (title.trim() && pdfString(title)) lines.push(`\\hypersetup{pdftitle={${pdfString(title)}}}`)
  if (used.has("listings")) lines.push("\\lstset{basicstyle=\\ttfamily\\small,breaklines=true,columns=flexible,keepspaces=true}")
  lines.push(...theoremDefinitions(ctx), ...numberingCommands(ctx))
  return lines.join("\n")
}
