import { readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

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

function renderCover(data: any): string {
  const { title, author, subject, date, college } = data
  return `
\\begin{titlepage}
\\centering
\\vspace*{3cm}

{\\Huge \\bfseries ${escapeLatex(title || "Untitled")}}\\\\[1cm]

\\large
${escapeLatex(college)}\\\\[0.5cm]
${escapeLatex(subject)}\\\\[1.5cm]

${escapeLatex(author)}\\\\[0.3cm]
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
${escapeLatex(content)}
`
}

function renderCode(data: any): string {
  const { language, code, caption } = data
  const lang = language || "text"
  return `
\\begin{lstlisting}[language=${lang}, caption={${escapeLatex(caption || "")}}, frame=single, breaklines=true]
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
\\textbf{Question:} ${escapeLatex(question || "")}

\\textbf{Solution:} ${escapeLatex(solution || "")}
`
}

function renderTable(data: any): string {
  const { caption, headers, rows } = data
  const cols = headers?.length || 1
  const colSpec = `|${headers.map(() => "c|").join("")}`

  const headerRow = `\\hline ${headers.join(" & ")} \\\\\\\\ \\hline`
  const bodyRows = (rows || [])
    .map((row: string[]) => `${row.join(" & ")} \\\\\\\\ \\hline`)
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

export function renderTemplate(
  templateName: string,
  title: string,
  blocks: any[]
): string {
  const master = loadTemplate(templateName)

  const body = blocks
    .map((block) => {
      const render = renderers[block.type]
      if (!render) return `% unknown block type: ${block.type}`
      return render(block.data)
    })
    .join("\n\n")

  return master
    .replace("{{title}}", escapeLatex(title))
    .replace("{{body}}", body)
}
