import { canonicalJson } from "@underleaf/document-core/digest"
import { frontMatterYaml, parseFrontMatter } from "@underleaf/document-core/front-matter"
import { compactReadRenderer } from "@underleaf/runtime-node/markdown/codec"
import type { UnderleafDocument } from "@underleaf/document-core/schema"

/**
 * What a write did, in the Markdown the agent reads and writes: each top-level block it changed,
 * before and after, plus every setting that changed. The agent checks its edit landed as meant
 * (the right sentence, the right row, nothing else) without reading the document again.
 */

const MAX_BLOCKS = 16
const MAX_CHARS = 8_000

type Json = Record<string, unknown>
export interface EditedBlock { id: string; before?: string; after?: string }
export interface EditReport { blocks: EditedBlock[]; settings?: Record<string, { before: unknown; after: unknown }>; frontMatter?: { before: string; after: string }; more?: string }

const idOf = (node: unknown) => (typeof node === "object" && node !== null && typeof (node as Json).id === "string" ? (node as Json).id as string : undefined)

async function markdownOf(node: unknown, documentIds: ReadonlySet<string>): Promise<string> {
  const blocks = await compactReadRenderer.render([node], { documentIds })
  return blocks.map((block) => block.markdown).join("\n\n")
}

function allIds(document: UnderleafDocument): Set<string> {
  const ids = new Set<string>()
  const visit = (nodes: readonly unknown[]) => { for (const node of nodes) { const id = idOf(node); if (id) ids.add(id); const children = (node as Json | null)?.children; if (Array.isArray(children)) visit(children) } }
  visit(document.content)
  return ids
}

export async function editReport(before: UnderleafDocument, after: UnderleafDocument): Promise<EditReport | undefined> {
  const was = new Map(before.content.map((node) => [idOf(node), node] as const))
  const now = new Map(after.content.map((node) => [idOf(node), node] as const))
  const changed: string[] = []
  // Document order: blocks as they now stand, then the removed ones where they were.
  for (const node of after.content) { const id = idOf(node); if (id && canonicalJson(node) !== canonicalJson(was.get(id) ?? null)) changed.push(id) }
  for (const node of before.content) { const id = idOf(node); if (id && !now.has(id)) changed.push(id) }

  const [idsBefore, idsAfter] = [allIds(before), allIds(after)]
  const blocks: EditedBlock[] = []
  let chars = 0
  for (const id of changed) {
    if (blocks.length >= MAX_BLOCKS || chars >= MAX_CHARS) break
    const entry: EditedBlock = { id }
    if (was.has(id)) entry.before = await markdownOf(was.get(id), idsBefore)
    if (now.has(id)) entry.after = await markdownOf(now.get(id), idsAfter)
    chars += (entry.before?.length ?? 0) + (entry.after?.length ?? 0)
    blocks.push(entry)
  }

  const report: EditReport = { blocks }
  const [a, b] = [before.publishing as Json, after.publishing as Json]
  const numbered = (publishing: Json) => (typeof publishing.headingNumbering === "string" && publishing.headingNumbering !== "" ? true : undefined)
  const yaml = (publishing: Json) => frontMatterYaml(parseFrontMatter(publishing.frontMatter), numbered(publishing), publishing.coverPage, publishing.maxPages)
  if (yaml(a) !== yaml(b)) report.frontMatter = { before: yaml(a), after: yaml(b) }
  const shownInYaml = new Set(["frontMatter", "headingNumbering", "coverPage", "maxPages"])
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (shownInYaml.has(key) || canonicalJson(a[key] ?? null) === canonicalJson(b[key] ?? null)) continue
    report.settings = { ...report.settings, [key]: { before: a[key] ?? null, after: b[key] ?? null } }
  }
  if (before.title !== after.title) report.settings = { ...report.settings, title: { before: before.title, after: after.title } }
  if (changed.length > blocks.length) report.more = `${changed.length - blocks.length} more changed blocks are not shown; read them with document_read if you need to check them.`
  return blocks.length || report.settings || report.frontMatter ? report : undefined
}
