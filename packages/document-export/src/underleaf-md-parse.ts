import { lintMarkdownSource, unwrapFigureDivs } from "./underleaf-md-lint"
import { CANONICAL_ELEMENT_TYPES } from "@underleaf/document-core/schema"
import type { AnyPluginConfig, Value } from "platejs"
import type { FrontMatter } from "@underleaf/document-core/front-matter"
import { splitFrontMatter, type CoverFromYaml } from "./underleaf-md-front-matter"
import { mergeBibliographyEntries, parseBibtex } from "@underleaf/document-core/bibtex"
import {
  CITATION_STYLES,
  CITE_NODE_DATA_SCHEMA,
  type BibliographyEntry,
} from "@underleaf/document-core/references"
import { CONTENT_SCHEMA, NODE_SPECIFIC_SCHEMAS, findTreeBoundsIssue } from "@underleaf/document-core/schema"
import { deserializeMarkdown } from "./markdown"
import { parseDivAttributes, type DivKind } from "./underleaf-md-div"
import { parseVisualFence } from "./underleaf-md-visual"
import { preprocessMarkdown, type CapturedFence, type CitationToken, type Preprocessed } from "./underleaf-md-preprocess"
import {
  CITE_CLOSE,
  CITE_OPEN,
  FENCE_CLOSE,
  FENCE_OPEN,
  ID_CLOSE,
  ID_OPEN,
  MAX_ID_LENGTH,
  UUID_V4,
  collectElementIds,
  isRecord,
  type Json,
  type MarkdownDiagnostic,
} from "./underleaf-md-shared"

export interface UnderleafParseContext {
  /** Every element ID already in the destination document. */
  existingIds?: Iterable<string>
  /** Bibliography keys of the destination document. */
  citationKeys?: Iterable<string>
  /** Whether the destination document already has a bibliography block. */
  hasBibliography?: boolean
  /** Source of generated IDs; defaults to random UUIDs. */
  idFactory?: () => string
  /** A bare `@key` becomes a citation only when the key is known (used for paste). */
  knownBareCitationsOnly?: boolean
  /** What to do with `{#id}`s already used in the document. */
  onIdConflict?: "report" | "regenerate"
  /** Markdown from a chat tool or Claude Docs: read `\(...\)` and `\[...\]` as math and drop HTML comments. */
  chatExport?: boolean
  /** IDs other parts of the same write declare: `@id` resolves to them as a cross-reference (never a conflict). */
  knownIds?: Iterable<string>
}

export interface UnderleafParseResult {
  content: Value
  diagnostics: MarkdownDiagnostic[]
  /** BibTeX texts that must merge into the destination's existing bibliography. */
  bibtexImports: string[]
  /** Explicit IDs that collide with existingIds (only with onIdConflict "report"). */
  idConflicts: string[]
  /** Leading pandoc-style YAML front matter (title, author, abstract, …), when present and valid. */
  frontMatter?: FrontMatter
  /** `number-sections: true|false` in the front matter. */
  numberSections?: boolean
  /** `cover:` in the front matter: the cover page to merge into publishing.coverPage. */
  cover?: CoverFromYaml
  /** `max-pages: N` in the front matter (null turns it off): writes tighten the layout to fit. */
  maxPages?: number | null
}

interface Entry {
  node: Json
  /** Explicit `{#id}`, when the Markdown declared one. */
  id?: string
  diagnostics: MarkdownDiagnostic[]
  /** Reports its diagnostics but adds no block. */
  drop?: boolean
}

const TOKEN_PATTERN = new RegExp(`${CITE_OPEN}(\\d+)${CITE_CLOSE}|[ \\t]*${ID_OPEN}([^${ID_CLOSE}]*)${ID_CLOSE}`, "g")
const ONLY_ID = new RegExp(`^\\s*${ID_OPEN}([^${ID_CLOSE}]*)${ID_CLOSE}\\s*$`)
const ONLY_FENCE = new RegExp(`^\\s*${FENCE_OPEN}(\\d+)${FENCE_CLOSE}\\s*$`)
const marksKey = (leaf: Json) => JSON.stringify(Object.entries(leaf).filter(([key]) => key !== "text").sort())

function textLeaf(text: string, like?: Json): Json {
  if (!like) return { text }
  const { text: _text, ...marks } = like
  return { ...marks, text }
}

interface Resolver {
  ids: string[]
  knownIds: ReadonlySet<string>
  citationKeys: ReadonlySet<string>
  knownOnly: boolean
  tokens: readonly CitationToken[]
  diagnostics: MarkdownDiagnostic[]
}

function citationNode(token: CitationToken, resolver: Resolver): Json | string {
  if (token.kind === "bare" && token.page) {
    if (resolver.knownIds.has(token.key)) return { type: "ref", target: token.key, form: "page", children: [{ text: "" }] }
    // Only cross-references have pages; anything else stays text.
    return `@${token.key}{.page}`
  }
  if (token.kind === "bare") {
    if (resolver.knownIds.has(token.key)) return { type: "ref", target: token.key, ...(token.number ? { form: "number" } : {}), children: [{ text: "" }] }
    if (resolver.knownOnly && !resolver.citationKeys.has(token.key)) return `${token.number ? "-" : ""}@${token.key}`
    return { type: "cite", keys: [token.key], form: token.number ? "normal" : "prose", children: [{ text: "" }] }
  }
  // "[@fig-a]" written for a figure: a cross-reference, not a citation, when the key names a block and no reference.
  if (token.keys.length === 1 && token.locator === undefined && resolver.knownIds.has(token.keys[0]!) && !resolver.citationKeys.has(token.keys[0]!)) {
    resolver.diagnostics.push({ code: "markdown-citation-is-reference", severity: "info", message: `[@${token.keys[0]}] names a block of this document, not a bibliography entry, so it is a cross-reference; write @${token.keys[0]} for cross-references.` })
    return { type: "ref", target: token.keys[0]!, children: [{ text: "" }] }
  }
  const candidate = { type: "cite", keys: token.keys, ...(token.locator === undefined ? {} : { locator: token.locator }), ...(token.prose ? { form: "prose" } : {}), children: [{ text: "" }] }
  if (CITE_NODE_DATA_SCHEMA.safeParse(candidate).success) return candidate
  resolver.diagnostics.push({ code: "markdown-citation-invalid", severity: "warning", message: `The citation [${token.keys.map((key) => `@${key}`).join("; ")}] has an invalid key or locator and was kept as text.${token.keys.some((key) => /[^\x20-\x7e]/.test(key)) ? " Citation keys are printable ASCII (as in BibTeX): rename the entry's key, for example mueller2020." : ""}` })
  return `[${token.keys.map((key) => `@${key}`).join("; ")}${token.locator ? `, ${token.locator}` : ""}]`
}

/** Merge adjacent text leaves with identical marks (Plate splits at breaks and expressions). */
function mergeLeaves(children: unknown[]): unknown[] {
  const result: unknown[] = []
  for (const child of children) {
    const last = result[result.length - 1]
    if (isRecord(child) && typeof child.text === "string" && isRecord(last) && typeof last.text === "string" && marksKey(child) === marksKey(last)) {
      result[result.length - 1] = { ...last, text: last.text + child.text }
    } else result.push(child)
  }
  return result
}

const OPAQUE_TYPES = new Set(["code_block", "code_line", "inline_equation", "equation"])

/**
 * A full ref already prints its kind ("Figure 2", "Theorem 1"), so the LaTeX habit
 * "Figure @fig-x" would print "Figure Figure 2". Drop that word before the ref.
 */
const SUPPLEMENT_BEFORE_REF = /(^|[\s(])(?:figures?|figs?\.|tables?|tabs?\.|sections?|secs?\.|§|equations?|eqs?\.|eqns?\.|theorems?|thms?\.|lemmas?|definitions?|defs?\.|corollar(?:y|ies)|propositions?|props?\.|remarks?|examples?|appendix|appendices|algorithms?|alg\.)[ \t\u00a0~]+$/i

function dropSupplementWord(result: unknown[]): void {
  const last = result[result.length - 1]
  if (!isRecord(last) || typeof last.text !== "string" || last.code === true) return
  const match = SUPPLEMENT_BEFORE_REF.exec(last.text)
  if (match) result[result.length - 1] = { ...last, text: last.text.slice(0, match.index + match[1]!.length) }
}

function resolveChildren(children: unknown[], resolver: Resolver): unknown[] {
  const merged = mergeLeaves(children)
  const result: unknown[] = []
  for (const child of merged) {
    if (!isRecord(child)) { result.push(child); continue }
    if (typeof child.text === "string") {
      if (child.code === true || !/[]/.test(child.text)) { result.push(child); continue }
      let cursor = 0
      TOKEN_PATTERN.lastIndex = 0
      for (let match = TOKEN_PATTERN.exec(child.text); match; match = TOKEN_PATTERN.exec(child.text)) {
        if (match.index > cursor) result.push(textLeaf(child.text.slice(cursor, match.index), child))
        cursor = match.index + match[0].length
        if (match[1] !== undefined) {
          const token = resolver.tokens[Number(match[1])]
          const node = token ? citationNode(token, resolver) : ""
          if (typeof node !== "string" && node.type === "ref" && node.form === undefined) dropSupplementWord(result)
          result.push(typeof node === "string" ? textLeaf(node, child) : node)
        } else resolver.ids.push(match[2]!)
      }
      if (cursor < child.text.length) result.push(textLeaf(child.text.slice(cursor), child))
      continue
    }
    if (typeof child.type === "string" && !OPAQUE_TYPES.has(child.type) && Array.isArray(child.children)) {
      result.push({ ...child, children: resolveChildren(child.children, resolver) })
    } else result.push(child)
  }
  // Plate keeps a text leaf on both sides of every inline element.
  const padded: unknown[] = []
  for (const [index, child] of result.entries()) {
    const inline = isRecord(child) && typeof child.type === "string" && child.text === undefined && (child.type === "cite" || child.type === "ref")
    const previous = result[index - 1]
    if (inline && (index === 0 || !isRecord(previous) || previous.text === undefined)) padded.push({ text: "" })
    padded.push(child)
    if (inline && index === result.length - 1) padded.push({ text: "" })
  }
  return padded.length ? padded : [{ text: "" }]
}

function stripGeneratedIds(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripGeneratedIds)
  if (!isRecord(value)) return value
  const { id, ...rest } = value
  const next: Json = typeof id === "string" && !UUID_V4.test(id) ? { ...rest, id } : rest
  if (Array.isArray(rest.children)) next.children = rest.children.map(stripGeneratedIds)
  return next
}

function plainText(value: unknown): string {
  if (Array.isArray(value)) return value.map(plainText).join("")
  if (!isRecord(value)) return ""
  if (typeof value.text === "string") return value.text
  return Array.isArray(value.children) ? plainText(value.children) : ""
}

const KNOWN_TYPES: ReadonlySet<string> = new Set(CANONICAL_ELEMENT_TYPES)

function underleafFence(fence: CapturedFence, diagnostics: MarkdownDiagnostic[]): Json[] {
  const reject = (message: string): Json[] => {
    diagnostics.push({ code: "markdown-fence-invalid", severity: "error", message })
    return [{ type: "code_block", lang: "json", children: fence.body.split("\n").map((line) => ({ type: "code_line", children: [{ text: line }] })) }]
  }
  let parsed: unknown
  try { parsed = JSON.parse(fence.body) } catch (error) {
    return reject(`The underleaf fence is not valid JSON (${error instanceof Error ? error.message : "parse error"}); it was kept as a code block.`)
  }
  // A void block (toc, entry, chart) written without its empty children gets them, rather than a second write.
  const nodes = (Array.isArray(parsed) ? parsed : [parsed]).map((node) => isRecord(node) && typeof node.type === "string" && node.children === undefined && KNOWN_TYPES.has(node.type) ? { ...node, children: [{ text: "" }] } : node)
  if (!nodes.length || !nodes.every((node) => isRecord(node) && typeof node.type === "string" && Array.isArray(node.children))) {
    return reject("The underleaf fence must contain a node object with a type and children (or an array of them); it was kept as a code block.")
  }
  const bounds = findTreeBoundsIssue(nodes)
  if (bounds) return reject(`The underleaf fence is too large: ${bounds.message}.`)
  for (const id of collectElementIds(nodes)) {
    if (id.length > MAX_ID_LENGTH) return reject(`The underleaf fence has a node ID longer than ${MAX_ID_LENGTH} characters; it was kept as a code block.`)
  }
  const issue = fenceNodeIssue(nodes)
  if (issue) return reject(issue)
  return nodes as Json[]
}

/** The first node in a fence that the document would refuse, so the fence alone is kept as code rather than the whole write failing. */
function fenceNodeIssue(nodes: unknown[]): string | null {
  const pending = [...nodes].reverse()
  while (pending.length) {
    const node = pending.pop()
    if (!isRecord(node) || typeof node.type !== "string") continue
    const kind = node.type
    if (!KNOWN_TYPES.has(kind)) return `The underleaf fence holds a "${[...kind].slice(0, 40).join("")}" block, which is not an Underleaf block type; it was kept as a code block. The block types are in underleaf://guide/authoring.`
    const issue = kind === "equation" || kind === "inline_equation"
      ? (typeof node.texExpression === "string" ? undefined : "Equation nodes require a string texExpression")
      : NODE_SPECIFIC_SCHEMAS[kind]?.safeParse(node).error?.issues[0]?.message
    if (issue) return `The underleaf fence's ${kind} block is invalid (${issue}); it was kept as a code block.${kind === "bibliography" ? " Write a bibliography as a ```bibtex fence." : ""}`
    if (Array.isArray(node.children)) pending.push(...[...node.children].reverse())
  }
  return null
}

interface BibliographyState { entry?: Entry; entries: BibliographyEntry[] }

function bibtexFence(fence: CapturedFence, context: UnderleafParseContext, state: BibliographyState, imports: string[]): Entry | null {
  if (context.hasBibliography) { imports.push(fence.body); return null }
  const parsed = parseBibtex(fence.body)
  const diagnostics: MarkdownDiagnostic[] = parsed.diagnostics.map((item) => ({
    code: item.code, severity: item.severity, message: `${item.key ? `${item.key}: ` : ""}${item.message}`,
  }))
  const merge = mergeBibliographyEntries(state.entries, parsed.entries, "skip")
  for (const key of merge.skipped) diagnostics.push({ code: "bibtex-key-conflict", severity: "warning", message: `${key}: kept the earlier bibliography entry and skipped the later one.` })
  const incoming = parsed.entries.filter((entry) => !merge.skipped.includes(entry.key))
  if (state.entry) {
    state.entries.push(...incoming)
    state.entry.node.entries = state.entries
    state.entry.diagnostics.push(...diagnostics)
    return null
  }
  if (!incoming.length) {
    const first = parsed.diagnostics.find((item) => item.severity === "error")
    return { node: { type: "code_block", lang: "bibtex", children: fence.body.split("\n").map((line) => ({ type: "code_line", children: [{ text: line }] })) }, diagnostics: [...diagnostics, { code: "bibtex-no-entries", severity: "error", message: `The bibtex fence contains no importable entries${first ? `: ${first.message}` : "."}` }] }
  }
  state.entries.push(...incoming)
  const id = /\{#([^\s{}\\]{1,256})\}/.exec(fence.info)?.[1]
  const style = /\bstyle=([a-z-]+)/.exec(fence.info)?.[1]
  let title: string | undefined
  const titleMatch = /\btitle=("(?:[^"\\]|\\.)*")/.exec(fence.info)
  if (titleMatch) { try { const decoded: unknown = JSON.parse(titleMatch[1]!); if (typeof decoded === "string") title = decoded } catch { /* ignored title */ } }
  const node: Json = {
    type: "bibliography",
    style: (CITATION_STYLES as readonly string[]).includes(style ?? "") ? style : "ieee",
    ...(title === undefined ? {} : { title }),
    entries: state.entries,
    children: [{ text: "" }],
  }
  const entry: Entry = { node, ...(id ? { id } : {}), diagnostics }
  state.entry = entry
  return entry
}

function idFromMeta(node: Json): string | undefined {
  if (node.type !== "code_block" || typeof node.meta !== "string") return undefined
  const match = /(?:^|\s)\{#([^\s{}\\]{1,256})\}\s*$/.exec(node.meta)
  if (!match) return undefined
  const rest = node.meta.slice(0, match.index).trim()
  if (rest) node.meta = rest
  else delete node.meta
  return match[1]
}

const EMPTY_PARAGRAPH: Json = { type: "p", children: [{ text: "" }] }

function divError(message: string): MarkdownDiagnostic {
  return { code: "markdown-div-invalid", severity: "error", message }
}

/**
 * A `::: {.kind …}` div: its body is parsed as Markdown of its own and becomes the node's children.
 * Theorems, callouts, `.columns` rows (of `.column` divs) share the grammar (`underleaf-md-div.ts`).
 */
function divEntry(fence: CapturedFence, plugins: readonly AnyPluginConfig[], resolver: Resolver, context: UnderleafParseContext, imports: string[], parent: DivKind | undefined): Entry {
  const { kind, id, ...values } = parseDivAttributes(fence.info)!
  const inner = preprocessMarkdown(fence.body)
  const innerResolver: Resolver = { ...resolver, ids: [], tokens: inner.citations, knownIds: new Set([...resolver.knownIds, ...inner.declaredIds]) }
  const raw = inner.source.trim() ? stripGeneratedIds(deserializeMarkdown(inner.source, plugins)) as Json[] : []
  const entries = mergeTableCaptions(classify(raw, inner, innerResolver, context, imports, plugins, kind))
  const children: Json[] = entries.map((entry) => (entry.id ? { ...entry.node, id: entry.id } : entry.node))
  const diagnostics = entries.flatMap((entry) => entry.diagnostics)
  let node: Json
  if (kind === "columns") {
    const columns = children.filter((child) => child.type === "column")
    if (!columns.length || columns.length !== children.length) diagnostics.push(divError("A ::: {.columns} div holds only ::: {.column} divs, at least one."))
    node = { type: "column_group", children: columns.length ? columns : [{ type: "column", children: [EMPTY_PARAGRAPH] }] }
  } else if (kind === "column") {
    if (parent !== "columns") diagnostics.push(divError("A ::: {.column} div belongs inside a ::: {.columns} div."))
    node = { type: "column", ...values, children: children.length ? children : [EMPTY_PARAGRAPH] }
  } else if (kind === "callout") {
    // A callout of one paragraph keeps its text directly, as the editor makes callouts; more blocks stay blocks.
    const only = children.length === 1 ? children[0] : undefined
    const inline = only && only.type === "p" && Object.keys(only).every((key) => key === "type" || key === "children") && Array.isArray(only.children) ? only.children : undefined
    node = { type: "callout", ...values, children: inline ?? (children.length ? children : [{ text: "" }]) }
  } else {
    node = { type: "theorem", kind, ...values, children: children.length ? children : [EMPTY_PARAGRAPH] }
  }
  return { node, ...(id === undefined ? {} : { id }), diagnostics }
}

function classify(raw: Json[], pre: Preprocessed, resolver: Resolver, context: UnderleafParseContext, imports: string[], plugins: readonly AnyPluginConfig[], parent?: DivKind): Entry[] {
  const entries: Entry[] = []
  const bibliography: BibliographyState = { entries: [] }
  for (const original of raw) {
    const children = Array.isArray(original.children) ? original.children : []
    const sole = original.type === "p" && children.length === 1 && isRecord(children[0]) && typeof children[0].text === "string" ? children[0].text : undefined
    const fenceMatch = sole === undefined ? null : ONLY_FENCE.exec(sole)
    if (fenceMatch) {
      const fence = pre.fences[Number(fenceMatch[1])]!
      if (fence.kind === "div") {
        entries.push(divEntry(fence, plugins, resolver, context, imports, parent))
      } else if (fence.kind === "bibtex") {
        const entry = bibtexFence(fence, context, bibliography, imports)
        if (entry) entries.push(entry)
      } else if (fence.kind === "chart" || fence.kind === "plot" || fence.kind === "drawing" || fence.kind === "mermaid" || fence.kind === "terminal" || fence.kind === "entry") {
        entries.push(parseVisualFence(fence.kind, fence) as Entry)
      } else {
        const diagnostics: MarkdownDiagnostic[] = []
        const nodes = underleafFence(fence, diagnostics)
        nodes.forEach((node, index) => entries.push({ node, ...(typeof node.id === "string" ? { id: node.id } : {}), diagnostics: index === 0 ? diagnostics : [] }))
      }
      continue
    }
    const idOnly = sole === undefined ? null : ONLY_ID.exec(sole)
    if (idOnly) {
      const previous = entries[entries.length - 1]
      if (previous) previous.id = idOnly[1]
      else entries.push({ node: { type: "p", children: [{ text: "" }] }, diagnostics: [{ code: "markdown-orphan-id", severity: "warning", message: `{#${idOnly[1]}} has no block before it to name.` }] })
      continue
    }
    resolver.ids = []
    const node: Json = { ...original, children: resolveChildren(children, resolver) }
    const metaId = idFromMeta(node)
    if (metaId) resolver.ids.push(metaId)
    if (node.type === "img" && node.preview === node.url) delete node.preview
    // `![caption](#fig-x)` is a figure placeholder, not an image file: the fence with {#fig-x} is the figure.
    if (node.type === "img" && typeof node.url === "string" && node.url.startsWith("#")) {
      entries.push({ node: { type: "p", children: [{ text: "" }] }, drop: true, diagnostics: [{ code: "markdown-image-anchor", severity: "warning", message: `![…](${node.url}) is not an image file, so it was left out. The block with {${node.url}} is the figure; write @${node.url.slice(1)} to refer to it.` }] })
      continue
    }
    entries.push({ node, ...(resolver.ids.length ? { id: resolver.ids[resolver.ids.length - 1] } : {}), diagnostics: [] })
  }
  return entries
}

/** `Table: caption {#id}` before a table (or, as pandoc also allows, right after it, where `: caption` works too) names and captions it. */
function mergeTableCaptions(entries: Entry[]): Entry[] {
  const result: Entry[] = []
  const captionText = (entry: Entry | undefined) => entry && entry.node.type === "p" && entry.node.listStyleType === undefined ? plainText(entry.node.children) : ""
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index]!
    const next = entries[index + 1]
    const text = captionText(entry)
    const following = captionText(next)
    if (entry.node.type === "table" && entry.node.caption === undefined && /^(?:Table:|:\s)/.test(following) && entries[index + 2]?.node.type !== "table") {
      const caption = following.replace(/^(?:Table)?:\s*/, "").trim()
      const table: Entry = { ...entry, node: { ...entry.node } }
      if (caption) table.node.caption = [{ text: caption }]
      if (next!.id) table.id = next!.id
      table.diagnostics = [...entry.diagnostics, ...next!.diagnostics]
      result.push(table)
      index += 1
      continue
    }
    if (next?.node.type === "table" && /^Table:/.test(text)) {
      const caption = text.replace(/^Table:\s*/, "").trim()
      const table: Entry = { ...next, node: { ...next.node } }
      if (caption) table.node.caption = [{ text: caption }]
      else delete table.node.caption
      if (entry.id && !next.id) table.id = entry.id
      table.diagnostics = [...entry.diagnostics, ...next.diagnostics]
      result.push(table)
      index += 1
      continue
    }
    result.push(entry)
  }
  return result
}

/** Keep claimed explicit IDs, give every other element a fresh one, in document order. */
function assignIds(node: unknown, used: Set<string>, claimed: Set<string>, factory: () => string): unknown {
  if (Array.isArray(node)) return node.map((child) => assignIds(child, used, claimed, factory))
  if (!isRecord(node) || typeof node.type !== "string" || !Array.isArray(node.children)) return node
  let id = typeof node.id === "string" && node.id ? node.id : undefined
  if (id && claimed.has(id)) claimed.delete(id)
  else {
    // A factory may repeat itself (or be mocked), so disambiguate instead of looping.
    const base = factory()
    id = base
    for (let suffix = 1; used.has(id); suffix += 1) id = `${base}-${suffix}`
  }
  used.add(id!)
  return { ...node, id, children: node.children.map((child) => assignIds(child, used, claimed, factory)) }
}

/**
 * Underleaf Markdown → V2 content. The one parser shared by web paste and the
 * agent `insertMarkdown` / `replaceWithMarkdown` operations.
 */
export function parseUnderleafMarkdown(markdown: string, plugins: readonly AnyPluginConfig[], context: UnderleafParseContext = {}): UnderleafParseResult {
  const split = splitFrontMatter(markdown)
  const diagnostics: MarkdownDiagnostic[] = []
  if (split.kind === "invalid") diagnostics.push({ code: "front-matter-invalid", severity: "error", message: split.message })
  if (split.kind === "ok" && split.ignored.length) diagnostics.push({ code: "front-matter-invalid", severity: "warning", message: `Front matter keys ${split.ignored.map((key) => `"${key}"`).join(", ")} are not used; set other options with set_publishing.` })
  const frontMatter = split.kind === "ok" ? { frontMatter: split.frontMatter, ...(split.numberSections === undefined ? {} : { numberSections: split.numberSections }), ...(split.cover ? { cover: split.cover } : {}), ...(split.maxPages !== undefined ? { maxPages: split.maxPages } : {}) } : {}
  const body = unwrapFigureDivs(split.kind === "none" ? markdown : split.rest)
  diagnostics.push(...lintMarkdownSource(body))
  const pre = preprocessMarkdown(body, context.chatExport ? { chatExport: true } : {})
  const bibtexImports: string[] = []
  if (!pre.source.trim()) return { content: [] as unknown as Value, diagnostics, bibtexImports, idConflicts: [], ...frontMatter }

  const existing = new Set(context.existingIds ?? [])
  const keys = new Set(context.citationKeys ?? [])
  for (const fence of pre.fences) if (fence.kind === "bibtex") for (const entry of parseBibtex(fence.body).entries) keys.add(entry.key)
  const resolver: Resolver = {
    ids: [], knownIds: new Set([...existing, ...pre.declaredIds, ...(context.knownIds ?? [])]), citationKeys: keys,
    knownOnly: context.knownBareCitationsOnly === true, tokens: pre.citations, diagnostics,
  }

  const raw = stripGeneratedIds(deserializeMarkdown(pre.source, plugins)) as Json[]
  const entries = mergeTableCaptions(classify(raw, pre, resolver, context, bibtexImports, plugins))

  const used = new Set(existing)
  const conflicts: string[] = []
  const seen = new Set<string>()
  const regenerate = context.onIdConflict === "regenerate"
  const factory = context.idFactory ?? (() => crypto.randomUUID())
  for (const entry of entries) {
    const explicit = entry.id ?? (typeof entry.node.id === "string" ? entry.node.id : undefined)
    delete entry.node.id
    // Nested IDs (inside an `underleaf` fence) must not collide with the destination either.
    const nested = [...collectElementIds(entry.node)]
    const taken = [...(explicit ? [explicit] : []), ...nested].find((id) => existing.has(id))
    if (taken !== undefined) {
      if (!regenerate) conflicts.push(taken)
      else { entry.node = stripGeneratedIdsDeep(entry.node) as Json; continue }
    }
    if (!explicit) continue
    if (seen.has(explicit)) {
      entry.diagnostics.push({ code: "markdown-duplicate-id", severity: "error", message: `{#${explicit}} is used by more than one block; later blocks were given new IDs.` })
      continue
    }
    seen.add(explicit)
    entry.node.id = explicit
  }
  const claimed = new Set<string>()
  for (const entry of entries) for (const id of collectElementIds(entry.node)) claimed.add(id)
  for (const id of claimed) used.add(id)
  const content: Json[] = []
  for (const entry of entries) {
    if (entry.drop) { diagnostics.push(...entry.diagnostics); continue }
    const node = assignIds(entry.node, used, claimed, factory) as Json
    content.push(node)
    const path = typeof node.id === "string" ? [node.id] : undefined
    for (const item of entry.diagnostics) diagnostics.push(path ? { ...item, path } : item)
  }
  const validated = CONTENT_SCHEMA.safeParse(content)
  if (!validated.success && !conflicts.length) {
    diagnostics.push({ code: "markdown-invalid-content", severity: "error", message: validated.error.issues[0]?.message ?? "The converted Markdown is not valid document content." })
  }
  return { content: content as unknown as Value, diagnostics, bibtexImports, idConflicts: [...new Set(conflicts)], ...frontMatter }
}

function stripGeneratedIdsDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripGeneratedIdsDeep)
  if (!isRecord(value)) return value
  const { id: _id, ...rest } = value
  return Array.isArray(rest.children) ? { ...rest, children: rest.children.map(stripGeneratedIdsDeep) } : rest
}

