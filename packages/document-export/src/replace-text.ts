import type { NativeDocumentState } from "@underleaf/document-core/operations"
import type { CompactBlock } from "./underleaf-md-blocks"
import { findInMarkdown, withKeptIds, type MarkdownMatch } from "./replace-markdown-match"
import { isRecord } from "./underleaf-md-shared"
import { frontMatterYaml, parseFrontMatter, COVER_FIELDS_IN_YAML } from "@underleaf/document-core/front-matter"
import { splitFrontMatter } from "./underleaf-md-front-matter"
import { canonicalJson } from "@underleaf/document-core/digest"

/**
 * `replaceText {find, replace, all?, nodeId?}`: plain find-and-replace for agents, the same
 * contract as an editor's Edit tool. It expands into native `setText` operations on the text
 * leaves that contain the match (and `setPublishing` for front-matter text), so receipts,
 * history and live rooms see ordinary edits. A match must sit inside one text leaf: text that
 * crosses formatting or a citation is reported with the leaf boundaries instead of guessed.
 *
 * Agents also search for what `document_read` compact shows them: a table row
 * (`| RSA | 70.2 | 133 |`), a chart's JSON, `@thm-main`, a `:::` fence. When the
 * text is not plain text but does occur in the compact Markdown, the blocks that
 * contain it are rewritten from their Markdown with `replaceWithMarkdown`; their
 * `{#id}`s are in that Markdown, so references keep resolving.
 */

export type BlockSerializer = (nodes: readonly unknown[]) => CompactBlock[]

export interface ReplaceTextArgs { find: string; replace: string; all: boolean; nodeId?: string }
interface Request { name: string; args: Record<string, unknown> }
interface LeafMatch { nodeId: string; path: number[]; text: string; count: number }

const FRONT_MATTER_TEXT = ["title", "subtitle", "abstract"] as const
/** Replacement text that only means something once parsed as Underleaf Markdown. */
const MARKDOWN_SYNTAX = /\[@|(?:^|[\s(\[])@[A-Za-z]|\$|\*\*|`|\n|\{#|^:::/m
const MARKDOWN_TOKENS = [/\[@/g, /(?:^|[\s(\[])@[A-Za-z]/g, /\$/g, /\*\*/g, /`/g, /\n/g, /\{#/g, /^:::/gm, /\[\^/g]
const count = (text: string, token: RegExp) => text.match(token)?.length ?? 0
/** The replacement adds Markdown the find did not have (a new block, a citation, math): it must be parsed, not stored as text. */
const addsMarkdown = (find: string, replace: string) => MARKDOWN_TOKENS.some((token) => count(replace, token) > count(find, token))

function countOf(text: string, find: string): number {
  let count = 0
  for (let at = text.indexOf(find); at >= 0; at = text.indexOf(find, at + find.length)) count += 1
  return count
}

/** Every text leaf, addressed by its nearest element with an ID and the child path below it. */
function collectLeaves(nodes: readonly unknown[], out: LeafMatch[], find: string, owner?: { id: string; path: number[] }): void {
  nodes.forEach((node, index) => {
    if (!isRecord(node)) return
    if (typeof node.text === "string" && node.type === undefined && owner) {
      const count = countOf(node.text, find)
      if (count) out.push({ nodeId: owner.id, path: [...owner.path, index], text: node.text, count })
      return
    }
    if (!Array.isArray(node.children)) return
    const next = typeof node.id === "string" && node.id ? { id: node.id, path: [] } : owner ? { id: owner.id, path: [...owner.path, index] } : undefined
    collectLeaves(node.children, out, find, next)
  })
}

function plainText(node: unknown): string {
  if (!isRecord(node)) return ""
  if (typeof node.text === "string") return node.text
  return Array.isArray(node.children) ? node.children.map(plainText).join("") : ""
}

function findById(nodes: readonly unknown[], id: string): Record<string, unknown> | undefined {
  for (const node of nodes) {
    if (!isRecord(node)) continue
    if (node.id === id) return node
    const found = Array.isArray(node.children) ? findById(node.children, id) : undefined
    if (found) return found
  }
  return undefined
}

/** Matches of `find` in the compact Markdown, as runs of whole top-level blocks. */
function markdownMatches(state: NativeDocumentState, find: string, serialize: BlockSerializer, nodeId?: string) {
  const blocks = serialize(state.content)
  let source = ""
  const spans = blocks.map((block, index) => {
    if (index > 0) source += block.joinPrevious
    const start = source.length
    source += block.markdown
    return { start, end: source.length, id: block.id }
  })
  const matches: Array<MarkdownMatch & { first: number; last: number }> = []
  for (const match of findInMarkdown(source, find)) {
    const first = spans.findIndex((span) => span.end > match.start)
    let last = first
    while (last + 1 < spans.length && spans[last]!.end < match.end) last += 1
    if (nodeId !== undefined && !spans.slice(first, last + 1).some((span) => span.id === nodeId)) continue
    matches.push({ ...match, first, last })
  }
  return { source, spans, matches }
}

function markdownReplacement(state: NativeDocumentState, args: ReplaceTextArgs, serialize: BlockSerializer): { ok: true; operations: Request[]; count: number } | { ok: false; error: string } | null {
  const { source, spans, matches } = markdownMatches(state, args.find, serialize, args.nodeId)
  if (!matches.length) return null
  if (matches.length > 1 && !args.all) {
    const ids = [...new Set(matches.map((match) => spans[match.first]!.id ?? "?"))]
    return { ok: false, error: `"${args.find}" matches ${matches.length} times in the document Markdown (in ${ids.map((id) => `"${id}"`).join(", ")}). Add surrounding text so it matches once, pass nodeId, or set all: true.` }
  }
  // Merge overlapping block runs, then rewrite each run once.
  const runs: Array<{ first: number; last: number }> = []
  for (const match of matches) {
    const previous = runs[runs.length - 1]
    if (previous && match.first <= previous.last) previous.last = Math.max(previous.last, match.last)
    else runs.push({ first: match.first, last: match.last })
  }
  const operations: Request[] = []
  for (const run of runs) {
    const ids = spans.slice(run.first, run.last + 1).map((span) => span.id)
    if (ids.some((id) => id === undefined)) return { ok: false, error: `"${args.find}" is inside a block without an ID; replace it with replaceWithMarkdown.` }
    const start = spans[run.first]!.start, end = spans[run.last]!.end
    let text = "", cursor = start
    for (const match of matches) {
      if (match.start < start || match.start >= end) continue
      const matched = source.slice(match.start, match.end)
      text += source.slice(cursor, match.start) + withKeptIds(matched, args.replace.trim(), match.ids)
      cursor = match.end
    }
    text += source.slice(cursor, end)
    if (!text.trim()) operations.push({ name: "removeNodes", args: { nodeIds: ids } })
    else operations.push({ name: "replaceWithMarkdown", args: { nodeIds: ids, markdown: text } })
  }
  return { ok: true, operations, count: matches.length }
}

/**
 * Text in the YAML front matter that `document_read` compact shows (`subtitle: Q3 2026`,
 * `number-sections: true`, a `cover:` field): edit that YAML and read it back, as a write would.
 * The edited YAML replaces the title block, so removing a line removes that field.
 */
function frontMatterReplacement(state: NativeDocumentState, args: ReplaceTextArgs): { ok: true; operations: Request[] } | { ok: false; error: string } | null {
  if (args.nodeId !== undefined) return null
  const publishing = state.publishing as Record<string, unknown>
  const numbered = typeof publishing.headingNumbering === "string" && publishing.headingNumbering !== ""
  // The read shows plain YAML; agents that quote every value (as older reads did) match the quoted form.
  const forms = [false, true].map((quoted) => frontMatterYaml(parseFrontMatter(publishing.frontMatter), numbered ? true : undefined, publishing.coverPage, publishing.maxPages, { quoted }))
  if (!forms[0]) return null
  const found = forms.map((yaml) => ({ yaml, matches: findInMarkdown(yaml, args.find) })).find((form) => form.matches.length)
  if (!found) return null
  // Only edit through YAML that reads back to exactly the stored title block; anything else could lose a field.
  const echo = splitFrontMatter(`${found.yaml}\n`)
  const stored = parseFrontMatter(publishing.frontMatter) ?? {}
  if (echo.kind !== "ok" || canonicalJson(echo.frontMatter) !== canonicalJson(stored)) {
    return { ok: false, error: "This title block has details the front-matter YAML cannot show exactly (such as an affiliation no author uses), so it was not edited as text. Change it with updatePublishing {frontMatter: {...}}, which merges field by field." }
  }
  const { yaml, matches } = found
  if (matches.length > 1 && !args.all) return { ok: false, error: `"${clipText(args.find, 120)}" matches ${matches.length} times in the front matter. Add surrounding text so it matches once, or set all: true.` }
  // Matches start after the find's leading indentation; take the same indentation off the replacement.
  const lead = /^[ \t]*/.exec(args.find.replace(/^\n+/, ""))![0]
  const body = args.replace.replace(/^\n+/, "")
  const replacement = lead && body.startsWith(lead) ? body.slice(lead.length) : body.trimStart()
  let edited = yaml
  for (const match of [...matches].reverse()) edited = edited.slice(0, match.start) + replacement + edited.slice(match.end)
  const split = splitFrontMatter(`${edited}\n`)
  if (split.kind === "none") {
    if (!edited.replace(/^---\s*|\s*---$/g, "").trim()) return { ok: true, operations: [{ name: "setPublishing", args: { publishing: { frontMatter: null, headingNumbering: null, maxPages: null } } }] }
    return { ok: false, error: "That edit leaves the front matter unreadable (it must stay `---` / key: value lines / `---`). Replace a value, not the fences." }
  }
  if (split.kind === "invalid") return { ok: false, error: split.message }
  // setPublishing merges: null removes what the edited YAML no longer has.
  const next: Record<string, unknown> = {
    frontMatter: Object.keys(split.frontMatter).length ? split.frontMatter : null,
    maxPages: typeof split.maxPages === "number" ? split.maxPages : null,
  }
  if (split.numberSections === true && !numbered) next.headingNumbering = "1"
  if (split.numberSections !== true && numbered) next.headingNumbering = null
  const current = isRecord(publishing.coverPage) ? publishing.coverPage : undefined
  if (split.cover) {
    // Fields YAML cannot show (a logo, a font) are kept; the ones it shows are replaced as edited.
    const kept = current ? Object.fromEntries(Object.entries(current).filter(([key]) => !COVER_FIELDS_IN_YAML.has(key))) : {}
    next.coverPage = { ...kept, ...split.cover }
  } else if (current && current.enabled !== false) {
    next.coverPage = { ...current, enabled: false }
  }
  return { ok: true, operations: [{ name: "setPublishing", args: { publishing: next } }] }
}

/**
 * The not-found error, with the closest passage when there is one: usually the text was reworded
 * or an earlier operation in the same batch already changed it, and the agent can retry from this.
 */
function notFound(find: string, scope: readonly unknown[]): string {
  const base = `"${clipText(find, 160)}" was not found in the document text or front matter (as it stands after any earlier operations in this batch).`
  const words = [...new Set(find.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}.%-]*/gu) ?? [])].filter((word) => word.length >= 3)
  if (words.length === 0) return base
  let best: { id: string; text: string; score: number } | undefined
  const visit = (nodes: readonly unknown[]) => {
    for (const node of nodes) {
      if (!isRecord(node)) continue
      const text = plainText(node)
      if (typeof node.id === "string" && text) {
        const lower = text.toLowerCase()
        const score = words.filter((word) => lower.includes(word)).length / words.length
        // Prefer the smallest block that scores best (a cell over its table).
        if (!best || score > best.score || (score === best.score && text.length < best.text.length)) best = { id: node.id, text, score }
      }
      if (Array.isArray(node.children)) visit(node.children)
    }
  }
  visit(scope)
  if (!best || best.score < 0.5) return base
  return `${base} Closest text, in {#${best.id}}: "${clipText(best.text, 240)}". Copy the find text from it, or replace that block with replaceWithMarkdown.`
}

function clipText(text: string, max: number): string {
  const single = text.replace(/\s+/g, " ").trim()
  return single.length <= max ? single : `${single.slice(0, max - 1)}…`
}

export function expandReplaceText(state: NativeDocumentState, args: ReplaceTextArgs, serialize?: BlockSerializer): { ok: true; operations: Request[] } | { ok: false; error: string } {
  const { find, replace, all, nodeId } = args
  let scope: readonly unknown[] = state.content
  if (nodeId !== undefined) {
    const root = findById(state.content, nodeId)
    if (!root) return { ok: false, error: `Node "${nodeId}" was not found.` }
    scope = [root]
  }
  const leaves: LeafMatch[] = []
  collectLeaves(scope, leaves, find)
  const frontMatter = nodeId === undefined && isRecord(state.publishing.frontMatter) ? state.publishing.frontMatter : undefined
  const frontFields = frontMatter
    ? FRONT_MATTER_TEXT.filter((field) => typeof frontMatter[field] === "string" && (frontMatter[field] as string).includes(find))
    : []
  const total = leaves.reduce((sum, leaf) => sum + leaf.count, 0)
    + frontFields.reduce((sum, field) => sum + countOf(frontMatter![field] as string, find), 0)

  // Text the agent copied from compact Markdown (a table row, a fence, an @ref) is not plain text,
  // and a replacement that writes Markdown ([@key], @ref, $math$, a new paragraph or block) must be
  // parsed, not stored as literal characters: both rewrite the containing blocks from their Markdown.
  if (serialize) {
    const leafTotal = leaves.reduce((sum, leaf) => sum + leaf.count, 0)
    const writesMarkdown = MARKDOWN_SYNTAX.test(replace) && addsMarkdown(find, replace)
    const viaMarkdown = markdownReplacement(state, args, serialize)
    if (viaMarkdown && !viaMarkdown.ok) return viaMarkdown
    if (viaMarkdown?.ok && (viaMarkdown.count > leafTotal || (writesMarkdown && viaMarkdown.count === leafTotal))) {
      if (frontFields.length && !all) return { ok: false, error: `"${find}" matches in the document and in the front matter; add surrounding text so it matches once, or set all: true.` }
      const extra: Request[] = []
      if (frontFields.length && frontMatter) {
        const updated = { ...frontMatter }
        for (const field of frontFields) updated[field] = (frontMatter[field] as string).split(find).join(replace)
        extra.push({ name: "setPublishing", args: { publishing: { ...state.publishing, frontMatter: updated } } })
      }
      return { ok: true, operations: [...viaMarkdown.operations, ...extra] }
    }
  }
  if (total === 0) {
    const viaYaml = frontMatterReplacement(state, args)
    if (viaYaml) return viaYaml
    // Say why when the text exists but crosses a formatting or citation boundary.
    const blocks = scope.filter((node) => plainText(node).includes(find)).map((node) => (isRecord(node) ? node.id : undefined)).filter(Boolean)
    return {
      ok: false,
      error: blocks.length
        ? `"${find}" spans formatting, a citation or a reference in ${blocks.map((id) => `"${id}"`).join(", ")}; replace a shorter run of plain text, or that block with replaceWithMarkdown.`
        : notFound(find, scope),
    }
  }
  if (total > 1 && !all) {
    const where = [...leaves.map((leaf) => leaf.nodeId), ...frontFields.map((field) => `frontMatter.${field}`)]
    return { ok: false, error: `"${find}" matches ${total} times (in ${[...new Set(where)].map((id) => `"${id}"`).join(", ")}). Add surrounding words so it matches once, pass nodeId, or set all: true.` }
  }

  const operations: Request[] = leaves.map((leaf) => ({ name: "setText", args: { nodeId: leaf.nodeId, path: leaf.path, text: leaf.text.split(find).join(replace) } }))
  if (frontFields.length && frontMatter) {
    const updated = { ...frontMatter }
    for (const field of frontFields) updated[field] = (frontMatter[field] as string).split(find).join(replace)
    operations.push({ name: "setPublishing", args: { publishing: { ...state.publishing, frontMatter: updated } } })
  }
  return { ok: true, operations }
}
