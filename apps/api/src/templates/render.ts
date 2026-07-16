import { readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { renderMarkdown } from "./markdown.js"

const __dirname = join(fileURLToPath(import.meta.url), "..")

function loadTemplate(name: string): string {
  return readFileSync(join(__dirname, `${name}.tex`), "utf-8")
}

function escapeLatex(text: string): string {
  return text
    .replace(/\\/g, "\\textbackslash{}")
    .replace(/{/g, "\\{")
    .replace(/}/g, "\\}")
    .replace(/_/g, "\\_")
    .replace(/&/g, "\\&")
    .replace(/%/g, "\\%")
    .replace(/\$/g, "\\$")
    .replace(/#/g, "\\#")
    .replace(/~/g, "\\textasciitilde{}")
    .replace(/\^/g, "\\textasciicircum{}")
}

export interface PdfOptions {
  pageNumbers: boolean
  headerFooter: boolean
  pageNumberOffset: number
  syntaxHighlighting: boolean
}

const defaultOptions: PdfOptions = {
  pageNumbers: true,
  headerFooter: true,
  pageNumberOffset: 0,
  syntaxHighlighting: true,
}

function renderCover(data: any): string {
  const { title, author, subject, date, college } = data
  const meta = []
  if (college) meta.push(`${escapeLatex(college)}\\\\\n\\vspace{0.5cm}`)
  if (subject) meta.push(`${escapeLatex(subject)}\\\\\n\\vspace{1.5cm}`)
  return `
\\begin{titlepage}
\\centering
\\vspace*{3cm}

{\\Huge \\bfseries ${escapeLatex(title || "Untitled")}}\\\\[1cm]

\\large
${meta.join("\n")}
\\vspace{0.3cm}
${escapeLatex(author || "")}

\\vspace{1cm}
\\today

\\vfill
\\end{titlepage}
\\newpage
`
}

function renderSection(data: any): string {
  const { heading, content } = data
  return `
\\section{${escapeLatex(heading || "Section")}}
${renderMarkdown(content)}
`
}

function renderCode(data: any): string {
  const { language, code, caption } = data
  const lang = language || "text"
  const cap = caption ? `, caption={${escapeLatex(caption)}}` : ""
  return `
\\begin{lstlisting}[language=${lang}${cap}]
${code}
\\end{lstlisting}
`
}

function renderImage(data: any): string {
  const { filename, caption } = data
  if (!filename) return ""
  return `
\\begin{figure}[H]
\\centering
\\includegraphics[width=\\textwidth]{${escapeLatex(filename)}}
\\caption{${escapeLatex(caption || "")}}
\\end{figure}
`
}

function renderProblem(data: any): string {
  const { number, question, solution } = data
  return `
\\subsection*{Problem ${number}}
\\textbf{Question:} ${renderMarkdown(question)}

\\textbf{Solution:} ${renderMarkdown(solution)}
`
}

function renderTable(data: any): string {
  const { caption, headers, rows, showHeader } = data
  const cols = Math.max(headers?.length || 1, 1)
  const colSpec = `|${Array.from({ length: cols }).map(() => "c|").join("")}`

  const showHdr = showHeader !== false
  const escapedHeaders = (headers || []).map((h: string) => escapeLatex(h))
  const headerRow = showHdr
    ? `\\hline ${escapedHeaders.join(" & ")} \\\\ \\hline`
    : `\\hline`
  const bodyRows = (rows || [])
    .map((row: string[]) => {
      const cells = Array.from({ length: cols }, (_, i) => escapeLatex(row[i] || ""))
      return `${cells.join(" & ")} \\\\ \\hline`
    })
    .join("\n")

  return `
\\begin{table}[H]
\\centering
\\begin{tabular}{${colSpec}}
${headerRow}
${bodyRows}
\\end{tabular}
\\caption{${escapeLatex(caption || "")}}
\\end{table}
`
}

const renderers: Record<string, (data: any) => string> = {
  cover: renderCover,
  section: renderSection,
  code: renderCode,
  image: renderImage,
  problem: renderProblem,
  table: renderTable,
}

function renderSyntaxHighlighting(enabled: boolean): string {
  if (enabled) return ""
  return `\\lstset{
  keywordstyle={},
  stringstyle={},
  commentstyle={},
}`
}

function renderHeaderFooterOptions(opts: PdfOptions): string {
  const { pageNumbers, headerFooter } = opts
  if (!pageNumbers && !headerFooter) {
    return `\\pagestyle{empty}
\\pagenumbering{gobble}`
  }
  if (!headerFooter) {
    return `\\pagestyle{plain}
\\pagenumbering{arabic}`
  }
  if (!pageNumbers) {
    return `\\pagestyle{fancy}
\\fancyhf{}
\\fancyhead[L]{\\leftmark}
\\fancyhead[R]{}
\\renewcommand{\\headrulewidth}{0.5pt}
\\fancyfoot[C]{}
\\pagenumbering{gobble}`
  }
  return `\\pagestyle{fancy}
\\fancyhf{}
\\fancyhead[L]{\\leftmark}
\\fancyhead[R]{\\thepage}
\\renewcommand{\\headrulewidth}{0.5pt}
\\fancyfoot[C]{}
\\pagenumbering{arabic}`
}

function renderPageNumberContent(opts: PdfOptions): string {
  if (opts.pageNumberOffset > 0 && opts.pageNumbers) {
    return `\\setcounter{page}{${opts.pageNumberOffset}}`
  }
  return ""
}

export function renderTemplate(
  templateName: string,
  title: string,
  blocks: any[],
  options?: Partial<PdfOptions>
): string {
  const opts = { ...defaultOptions, ...options }
  let master = loadTemplate(templateName)

  const body = blocks
    .map((block) => {
      const render = renderers[block.type]
      if (!render) return `% unknown block type: ${block.type}`
      return render(block.data)
    })
    .join("\n\n")

  master = master
    .replace("{{title}}", escapeLatex(title))
    .replace("{{body}}", body)
    .replace("{{headerFooterContent}}", renderHeaderFooterOptions(opts))
    .replace("{{pageNumberContent}}", renderPageNumberContent(opts))
    .replace("{{syntaxHighlightingContent}}", renderSyntaxHighlighting(opts.syntaxHighlighting))

  return master
}
