import type { FrontMatter } from "@underleaf/document-core/front-matter"
import { joinBlocks, type CompactBlock } from "./underleaf-md-blocks"
import { isRecord } from "./underleaf-md-shared"
import { applyVariablesToValue } from "./variables"

/**
 * Markdown for people: the Underleaf dialect (so citations, cross-references,
 * diagrams and the bibliography survive) with the title block as YAML front
 * matter and without the generated block IDs nothing refers to.
 */

const GENERATED_ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/
const ID_SUFFIX = new RegExp(` \\{#(${GENERATED_ID.source})\\}`, "g")
const ID_LINE = new RegExp(`\\n\\{#(${GENERATED_ID.source})\\}(?=\\n|$)`, "g")

const yamlString = (value: string): string => JSON.stringify(value)

/** The front matter as a pandoc-style YAML block that `splitFrontMatter` reads back. */
export function serializeFrontMatterYaml(frontMatter: FrontMatter | undefined): string {
  if (!frontMatter) return ""
  const lines: string[] = []
  if (frontMatter.title?.trim()) lines.push(`title: ${yamlString(frontMatter.title)}`)
  if (frontMatter.subtitle?.trim()) lines.push(`subtitle: ${yamlString(frontMatter.subtitle)}`)
  if (frontMatter.authors?.length) {
    lines.push("author:")
    for (const author of frontMatter.authors) {
      lines.push(`  - name: ${yamlString(author.name)}`)
      const affiliations = (author.affiliations ?? []).map((index) => frontMatter.affiliations?.[index]).filter((name): name is string => Boolean(name))
      if (affiliations.length) lines.push(`    affiliation: [${affiliations.map(yamlString).join(", ")}]`)
      if (author.email) lines.push(`    email: ${yamlString(author.email)}`)
      if (author.orcid) lines.push(`    orcid: ${yamlString(author.orcid)}`)
      if (author.corresponding) lines.push("    corresponding: true")
    }
  }
  if (frontMatter.date?.trim()) lines.push(`date: ${yamlString(frontMatter.date)}`)
  if (frontMatter.keywords?.length) lines.push(`keywords: [${frontMatter.keywords.map(yamlString).join(", ")}]`)
  if (frontMatter.abstract?.trim()) lines.push(`abstract: ${yamlString(frontMatter.abstract.trim())}`)
  return lines.length ? `---\n${lines.join("\n")}\n---\n\n` : ""
}

function referencedTargets(nodes: readonly unknown[]): Set<string> {
  const targets = new Set<string>()
  const visit = (node: unknown) => {
    if (Array.isArray(node)) { node.forEach(visit); return }
    if (!isRecord(node)) return
    if (node.type === "ref" && typeof node.target === "string") targets.add(node.target)
    if (Array.isArray(node.children)) visit(node.children)
  }
  visit(nodes)
  return targets
}

function withoutUnusedIds(block: CompactBlock, keep: ReadonlySet<string>): CompactBlock {
  if (block.fenced) return block
  const drop = (match: string, id: string) => (keep.has(id) ? match : "")
  const markdown = block.markdown.replace(ID_SUFFIX, drop).replace(ID_LINE, drop)
  // A table whose caption line only carried its ID.
  return { ...block, markdown: markdown.replace(/^Table:[ \t]*\n+/, "") }
}

export interface MarkdownExportOptions {
  frontMatter?: FrontMatter
  variables?: Array<{ key: string; value: string }>
}

export function exportUnderleafMarkdown(
  serializeBlocks: (nodes: readonly unknown[]) => CompactBlock[],
  nodes: readonly unknown[],
  options: MarkdownExportOptions = {},
): string {
  const content = applyVariablesToValue([...nodes], options.variables)
  const keep = referencedTargets(content)
  const body = joinBlocks(serializeBlocks(content).map((block) => withoutUnusedIds(block, keep)))
  return `${serializeFrontMatterYaml(options.frontMatter)}${body}\n`
}
