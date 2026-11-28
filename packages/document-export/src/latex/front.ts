import { frontMatterHasContent, parseFrontMatter, type FrontMatter } from "@underleaf/document-core/front-matter"
import { escapeLatex } from "./escape"
import { LatexContext } from "./context"

const line = (text: string) => escapeLatex(text, { singleLine: true })

function authorLine(frontMatter: FrontMatter, index: number): string {
  const author = frontMatter.authors![index]!
  const marks = (author.affiliations ?? []).map((affiliation) => affiliation + 1).join(",")
  const notes = [
    author.corresponding && author.email ? `Corresponding author: \\texttt{${line(author.email)}}` : author.corresponding ? "Corresponding author" : author.email ? `\\texttt{${line(author.email)}}` : "",
    author.orcid ? `ORCID: ${author.orcid}` : "",
  ].filter(Boolean)
  return `${line(author.name)}${marks ? `\\textsuperscript{${marks}}` : ""}${notes.length > 0 ? `\\thanks{${notes.join("; ")}}` : ""}`
}

function titleBlock(ctx: LatexContext, frontMatter: FrontMatter): string[] {
  const title = frontMatter.title?.trim() || ctx.input.title.trim()
  const subtitle = frontMatter.subtitle?.trim()
  const authors = frontMatter.authors ?? []
  const lines = [`\\title{${line(title)}${subtitle ? `\\\\[0.6ex]\\large ${line(subtitle)}` : ""}}`]
  const affiliations = frontMatter.affiliations ?? []
  const names = authors.map((_author, index) => authorLine(frontMatter, index)).join(", ")
  const places = affiliations.map((place, index) => `\\textsuperscript{${index + 1}}${line(place)}`)
  const block = [names, ...(places.length > 0 ? [`\\\\[1ex]\\small ${places.join(" \\\\ ")}`] : [])].join("")
  lines.push(`\\author{${block}}`, `\\date{${frontMatter.date?.trim() ? line(frontMatter.date) : ""}}`)
  return lines
}

/** The `\title`/`\author`/`\date` declarations, which must precede `\begin{document}`. */
export function frontMatterDeclarations(ctx: LatexContext): string {
  const frontMatter = parseFrontMatter(ctx.input.publishing.frontMatter)
  if (!frontMatter || !(frontMatter.title || frontMatter.subtitle || frontMatter.authors?.length || frontMatter.date)) return ""
  return titleBlock(ctx, frontMatter).join("\n")
}

/** `\maketitle`, the abstract and the keywords, written at the start of the body. */
export function frontMatterBody(ctx: LatexContext): string {
  const frontMatter = parseFrontMatter(ctx.input.publishing.frontMatter)
  if (!frontMatter || !frontMatterHasContent(frontMatter)) return ""
  const parts: string[] = []
  if (frontMatter.title || frontMatter.subtitle || frontMatter.authors?.length || frontMatter.date) parts.push("\\maketitle")
  const abstract = frontMatter.abstract?.trim()
  if (abstract) parts.push(`\\begin{abstract}\n${abstract.split(/\n\s*\n/).map(line).join("\n\n")}\n\\end{abstract}`)
  if (frontMatter.keywords?.length) parts.push(`\\noindent\\textbf{Keywords:} ${frontMatter.keywords.map(line).join(", ")}\\par`)
  return parts.join("\n\n")
}
