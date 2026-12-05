import { preprocessMarkdown } from "./underleaf-md-preprocess"
import { applyNativeDocumentOperations, type NativeDocumentState, type NativeOperationDiagnostic } from "@underleaf/document-core/operations"
import { MARKDOWN_OPERATION_ARGUMENT_SCHEMAS, isMarkdownOperationName } from "@underleaf/document-core/markdown-operations"
import type { UnderleafParseContext, UnderleafParseResult } from "./underleaf-md-parse"
import { collectElementIds, fingerprint, isRecord } from "./underleaf-md-shared"
import { expandReplaceText, type BlockSerializer, type ReplaceTextArgs } from "./replace-text"
import { applyStylePatch, DEFAULT_THEME_ID, styleIssues } from "@underleaf/document-core/theme"
import { applyStyleValues, builtInStyleById, RETIRED_STYLE_PAGE_LAYOUTS } from "@underleaf/document-core/style"
import { safeCoverLogo } from "./print/print-front"
import { withoutOmittedMarkers } from "@underleaf/document-core/omitted-data"
import { isPlaceholderTitle } from "@underleaf/document-core/title-sync"
import { affiliationsByName, dropManualHeadingNumbers, dropManualQed } from "./agent-habits"

/**
 * Expands `insertMarkdown` / `replaceWithMarkdown` into native operations
 * using the same parser as web paste. Generated IDs derive from the
 * operationId, so a retried operation produces byte-identical nodes.
 */

export interface MarkdownOperationRequest { name: string; args: Record<string, unknown> }

export type ExpandedMarkdownOperations =
  | { ok: true; operations: MarkdownOperationRequest[]; diagnostics: NativeOperationDiagnostic[]; sourceIndexes: number[] }
  | { ok: false; error: string; operationIndex: number; failures?: OperationFailure[] }

/** One failed operation in a batch. A batch reports every failure at once, so one retry can fix them all. */
export interface OperationFailure { operationIndex: number; error: string }

export interface MarkdownParser {
  parse(markdown: string, context?: UnderleafParseContext): UnderleafParseResult
  /** Compact serialization, so replaceText can also match what document_read showed. */
  serializeBlocks?: BlockSerializer
}

const INSERT_CHUNK = 100

function bibliographyKeys(content: readonly unknown[]): string[] {
  const bibliography = content.find((node) => isRecord(node) && node.type === "bibliography")
  const entries = isRecord(bibliography) && Array.isArray(bibliography.entries) ? bibliography.entries : []
  return entries.flatMap((entry) => (isRecord(entry) && typeof entry.key === "string" ? [entry.key] : []))
}

function nativeFor(
  parser: MarkdownParser,
  working: NativeDocumentState,
  operation: MarkdownOperationRequest,
  next: () => string,
  batchIds: ReadonlySet<string> = new Set(),
): { ok: true; operations: MarkdownOperationRequest[]; diagnostics: NativeOperationDiagnostic[] } | { ok: false; error: string } {
  const schema = MARKDOWN_OPERATION_ARGUMENT_SCHEMAS[operation.name as keyof typeof MARKDOWN_OPERATION_ARGUMENT_SCHEMAS]
  const args = schema.safeParse(operation.args)
  if (!args.success) return { ok: false, error: args.error.issues[0]?.message ?? `Invalid ${operation.name} operation` }
  if (operation.name === "updatePublishing") {
    // Agents often wrap the fields as {publishing: {...}} like setPublishing; accept that shape.
    const raw = args.data as Record<string, unknown>
    const patch = Object.keys(raw).length === 1 && isRecord(raw.publishing) ? raw.publishing as Record<string, unknown> : raw
    const current = working.publishing as Record<string, unknown>
    // frontMatter merges field by field; null (or an empty list or string) removes a field.
    const currentFront = isRecord(current.frontMatter) ? current.frontMatter : {}
    // `author` is the YAML front-matter key; in the settings it is `authors`. Same field, same shape.
    const renamedAuthor = isRecord(patch.frontMatter) && "author" in patch.frontMatter && !("authors" in patch.frontMatter)
    const written = renamedAuthor ? (({ author, ...rest }) => ({ ...rest, authors: Array.isArray(author) ? author : [author] }))(patch.frontMatter as Record<string, unknown>) : patch.frontMatter
    const frontPatch = isRecord(written) ? affiliationsByName(written, currentFront.affiliations) : undefined
    const merged = frontPatch ? withoutEmpty({ ...currentFront, ...frontPatch }) : undefined
    // New authors without a new affiliation list: drop affiliations nobody belongs to any more, or they still print.
    const frontMatter = merged && frontPatch && "authors" in frontPatch && !("affiliations" in frontPatch) ? withoutUnusedAffiliations(merged) : merged
    // coverPage merges field by field too, and naming any cover field turns the cover on unless enabled is false.
    let coverPage: Record<string, unknown> | undefined
    if (isRecord(patch.coverPage)) {
      // A logo echoed back from a compact read is a marker, not an image: keep the stored one.
      const coverPatch = withoutOmittedMarkers(patch.coverPage)
      const issue = coverPageIssue(coverPatch)
      if (issue) return { ok: false, error: issue }
      const enabled = typeof coverPatch.enabled === "boolean" ? coverPatch.enabled : true
      coverPage = withoutEmpty({ ...(isRecord(current.coverPage) ? current.coverPage : {}), ...coverPatch, enabled })
    } else if (patch.coverPage !== undefined && patch.coverPage !== null) {
      return { ok: false, error: COVER_PAGE_HINT }
    }
    // Theme and style tokens go through the theme rules: a theme switch starts from the preset, style merges token by token.
    const { theme, style, ...rest } = patch
    if (theme !== undefined || style !== undefined) {
      const issues = styleIssues(theme === undefined ? current.theme : theme, style === undefined ? undefined : style)
      if (issues.length > 0) return { ok: false, error: issues.map((issue) => issue.message).join(" ") }
    }
    // Switching theme applies that style and records it; tokens then merge on top.
    let themed = current
    if (theme !== undefined) {
      const definition = builtInStyleById(typeof theme === "string" ? theme : DEFAULT_THEME_ID)
      themed = definition ? applyStyleValues(current, definition.values, { id: definition.id, name: definition.name }) : applyStylePatch(current, { theme: theme as string | null })
      // A retired layout recipe named on purpose still sets the page as it used to.
      if (definition && typeof theme === "string" && RETIRED_STYLE_PAGE_LAYOUTS[theme]) themed = { ...themed, ...RETIRED_STYLE_PAGE_LAYOUTS[theme] }
    }
    if (style !== undefined) themed = applyStylePatch(themed, { style: style as Record<string, unknown> | null })
    const publishing: Record<string, unknown> = { ...themed, ...rest, ...(frontMatter ? { frontMatter } : {}), ...(coverPage ? { coverPage } : {}) }
    return { ok: true, operations: [{ name: "setPublishing", args: { publishing } }], diagnostics: renamedAuthor ? [{ code: "front-matter-author-renamed", severity: "info", message: "frontMatter.author was read as frontMatter.authors (the YAML key is author, the setting is authors)." }] : [] }
  }
  if (operation.name === "replaceText") {
    const replaced = expandReplaceText(working, args.data as ReplaceTextArgs, parser.serializeBlocks ? (nodes) => parser.serializeBlocks!(nodes) : undefined)
    if (!replaced.ok) return replaced
    // A Markdown-source match comes back as replaceWithMarkdown: expand it in turn, in order.
    const operations: MarkdownOperationRequest[] = []
    const diagnostics: NativeOperationDiagnostic[] = []
    let current = working
    for (const item of replaced.operations) {
      const expanded = item.name === "replaceWithMarkdown" ? nativeFor(parser, current, item, next, batchIds) : { ok: true as const, operations: [item], diagnostics: [] }
      if (!expanded.ok) return expanded
      const applied = applyNativeDocumentOperations(current, expanded.operations as never)
      if (!applied.success) return { ok: false, error: applied.error }
      current = applied.state
      operations.push(...expanded.operations)
      diagnostics.push(...expanded.diagnostics)
    }
    return { ok: true, operations, diagnostics }
  }
  const content = working.content as readonly unknown[]
  let removed: string[] = []
  let anchor: { afterId?: string; beforeId?: string } = {}
  let excluded = new Set<string>()
  let remaining: readonly unknown[] = content
  let replaced: Array<{ id: string; type?: unknown }> = []

  if (operation.name === "replaceWithMarkdown") {
    const nodeIds = (args.data as { nodeIds: string[] }).nodeIds
    const positions = nodeIds.map((id) => content.findIndex((node) => isRecord(node) && node.id === id))
    const missing = nodeIds.find((_id, index) => positions[index]! < 0)
    if (missing !== undefined) return { ok: false, error: `Top-level node "${missing}" was not found.` }
    const sorted = [...positions].sort((a, b) => a - b)
    if (sorted.some((position, index) => position !== sorted[0]! + index)) {
      return { ok: false, error: "replaceWithMarkdown nodeIds must be a contiguous run of top-level nodes." }
    }
    replaced = sorted.map((position) => content[position] as { id: string; type?: unknown })
    removed = replaced.map((node) => node.id)
    excluded = collectElementIds(sorted.map((position) => content[position]))
    remaining = content.filter((_node, index) => index < sorted[0]! || index > sorted[sorted.length - 1]!)
    const before = content[sorted[0]! - 1] as { id?: string } | undefined
    const after = content[sorted[sorted.length - 1]! + 1] as { id?: string } | undefined
    anchor = before?.id ? { afterId: before.id } : after?.id ? { beforeId: after.id } : {}
  } else {
    const { afterId, beforeId } = args.data as { afterId?: string; beforeId?: string }
    anchor = { ...(afterId ? { afterId } : {}), ...(beforeId ? { beforeId } : {}) }
  }

  const existingIds = [...collectElementIds(content)].filter((id) => !excluded.has(id))
  const generated = new Set<string>()
  let parsed: UnderleafParseResult
  try {
    parsed = parser.parse((args.data as { markdown: string }).markdown, {
      existingIds,
      citationKeys: bibliographyKeys(remaining),
      hasBibliography: remaining.some((node) => isRecord(node) && node.type === "bibliography"),
      idFactory: () => { const id = next(); generated.add(id); return id },
      onIdConflict: "report",
      knownIds: batchIds,
    })
  } catch {
    return { ok: false, error: "The Markdown could not be converted (it may be nested too deeply). Simplify it or split the write." }
  }
  if (parsed.idConflicts.length) {
    return { ok: false, error: `The Markdown {#${parsed.idConflicts[0]}} collides with an existing node ID in this document. Use a different ID, omit it, or replace that node with replaceWithMarkdown.` }
  }
  const nodes = parsed.content as unknown as Array<{ id: string; type?: unknown }>
  const numbering = parsed.numberSections ?? (typeof working.publishing.headingNumbering === "string")
  const habits = [...dropManualHeadingNumbers(nodes, numbering), ...dropManualQed(nodes)]
  // A rewritten block that declares no {#id} keeps the ID of the block it replaces (same position,
  // same type), so references to it, and later operations in the same batch, still find it.
  const declared = new Set(nodes.map((node) => node.id).filter((id) => !generated.has(id)))
  nodes.forEach((node, index) => {
    const old = replaced[index]
    if (old && generated.has(node.id) && old.type === node.type && !declared.has(old.id)) node.id = old.id
  })
  if (!nodes.length && !parsed.bibtexImports.length && !parsed.frontMatter) return { ok: false, error: "The Markdown contains no blocks to write." }

  const operations: MarkdownOperationRequest[] = []
  if (removed.length) operations.push({ name: "removeNodes", args: { nodeIds: removed } })
  let chunkAnchor = anchor
  for (let start = 0; start < nodes.length; start += INSERT_CHUNK) {
    const chunk = nodes.slice(start, start + INSERT_CHUNK)
    operations.push({ name: "insertNodes", args: { nodes: chunk, ...chunkAnchor } })
    chunkAnchor = { afterId: chunk[chunk.length - 1]!.id }
  }
  for (const bibtex of parsed.bibtexImports) operations.push({ name: "importBibtex", args: { bibtex } })
  if (parsed.frontMatter) {
    // Front matter merges field by field, so a write that only sets the abstract keeps the authors.
    const current = isRecord(working.publishing.frontMatter) ? working.publishing.frontMatter : {}
    // setPublishing merges: null turns numbering (or max-pages) off.
    const numbering = parsed.numberSections === undefined
      ? working.publishing
      : { ...working.publishing, headingNumbering: parsed.numberSections ? working.publishing.headingNumbering ?? "1" : null }
    // `cover:` merges into the cover page the same way updatePublishing coverPage does.
    const coverPage = parsed.cover ? coverFromFrontMatter(working.publishing.coverPage, parsed.cover) : undefined
    const pages = parsed.maxPages === undefined ? numbering : { ...numbering, maxPages: parsed.maxPages }
    operations.push({ name: "setPublishing", args: { publishing: { ...pages, frontMatter: { ...current, ...parsed.frontMatter }, ...(coverPage ? { coverPage } : {}) } } })
  }
  const heading = nodes[0]
  if (heading?.type === "h1" && isPlaceholderTitle(working.title) && !hasPrintedTitle(working, parsed)) {
    // An agent filling an unnamed document starts it with "# Name": name the document after it.
    const applied = applyNativeDocumentOperations(working, operations as never)
    const first = applied.success ? applied.state.content[0] : undefined
    const name = plainText(heading).trim()
    if (isRecord(first) && first.id === heading.id && name) operations.push({ name: "setTitle", args: { title: name.slice(0, 200) } })
  }
  // `title:` in the front matter prints a title block; a first "# Same title" prints it again.
  const printedTitle = parsed.frontMatter?.title?.trim()
  if (printedTitle && heading?.type === "h1" && plainText(heading).trim().toLowerCase() === printedTitle.toLowerCase()) {
    habits.push({ code: "front-matter-title-repeated", severity: "warning", message: `The front matter's title "${printedTitle.slice(0, 80)}" prints a title block, and the first heading prints it again. Keep one: for a resume or letter, drop title/author from the front matter; for a paper, drop the heading.`, path: [heading.id] })
  }
  const diagnostics: NativeOperationDiagnostic[] = [...parsed.diagnostics, ...habits].map((item) => ({
    code: item.code,
    severity: item.severity,
    message: item.message,
    ...(item.path ? { path: item.path } : {}),
  }))
  return { ok: true, operations, diagnostics }
}

export function createMarkdownOperationExpander(parser: MarkdownParser) {
  return function expandMarkdownOperations(
    state: NativeDocumentState,
    operations: readonly MarkdownOperationRequest[],
    operationId: string,
  ): ExpandedMarkdownOperations {
    const salt = fingerprint(operationId)
    let counter = 0
    const next = () => `md-${salt}-${(counter += 1)}`
    const expanded: MarkdownOperationRequest[] = []
    const sourceIndexes: number[] = []
    const diagnostics: NativeOperationDiagnostic[] = []
    let working = state
    let live = true
    const failures: OperationFailure[] = []
    // An operation may refer (@cor-a) to a block a later operation in the same batch adds: every ID the
    // batch declares is known to all of its operations. A target that never appears is still reported.
    const batchIds = new Set<string>()
    for (const operation of operations) {
      const text = [operation.args.markdown, operation.args.replace].find((value): value is string => typeof value === "string")
      if (!text || !isMarkdownOperationName(operation.name)) continue
      // A write over the size or nesting limits is rejected below without being read; reading it here first cost seconds.
      if (!MARKDOWN_OPERATION_ARGUMENT_SCHEMAS[operation.name as keyof typeof MARKDOWN_OPERATION_ARGUMENT_SCHEMAS].safeParse(operation.args).success) continue
      // Too deep to read: the operation's own parse below reports it.
      try { for (const id of preprocessMarkdown(text).declaredIds) batchIds.add(id) } catch { /* reported below */ }
    }
    for (const [index, operation] of operations.entries()) {
      if (!isMarkdownOperationName(operation.name)) {
        expanded.push(operation)
        sourceIndexes.push(index)
        if (live) {
          const applied = applyNativeDocumentOperations(working, [operation])
          if (applied.success) working = applied.state
          else if (failures.length) failures.push({ operationIndex: index, error: applied.error })
          else live = false // the engine reports this failure at its own index
        }
        continue
      }
      if (!live) return { ok: false, error: "An earlier operation in the batch failed, so this Markdown could not be converted.", operationIndex: index }
      const native = nativeFor(parser, working, operation, next, batchIds)
      const applied = native.ok ? applyNativeDocumentOperations(working, native.operations) : undefined
      if (!native.ok || !applied?.success) {
        // Keep going without this operation, so the agent hears about every failure in one round trip.
        const error = native.ok ? (applied as { error: string }).error : native.error
        failures.push({ operationIndex: index, error: explainBatchConflict(parser, state, working, operation, error) })
        continue
      }
      working = applied.state
      for (const item of native.operations) { expanded.push(item); sourceIndexes.push(index) }
      diagnostics.push(...native.diagnostics)
    }
    if (failures.length) return batchFailure(failures, operations.length)
    return { ok: true, operations: expanded, diagnostics, sourceIndexes }
  }
}

/** One message naming every failed operation; the batch applied nothing. */
function batchFailure(failures: OperationFailure[], total: number): ExpandedMarkdownOperations {
  const first = failures[0]!
  if (failures.length === 1) return { ok: false, error: first.error, operationIndex: first.operationIndex, failures }
  const listed = failures.map((failure) => `[${failure.operationIndex}] ${failure.error}`).join(" ")
  return {
    ok: false,
    operationIndex: first.operationIndex,
    failures,
    error: `${failures.length} of ${total} operations failed and nothing was applied; resend the batch with these fixed: ${listed}`,
  }
}

/**
 * A replaceText whose text was there before the batch but not by its turn was changed by an earlier
 * operation in the same batch (two edits to one sentence). Say so instead of "not found".
 */
function explainBatchConflict(parser: MarkdownParser, original: NativeDocumentState, working: NativeDocumentState, operation: MarkdownOperationRequest, error: string): string {
  if (operation.name !== "replaceText" || original === working || !/was not found/.test(error)) return error
  const args = MARKDOWN_OPERATION_ARGUMENT_SCHEMAS.replaceText.safeParse(operation.args)
  if (!args.success) return error
  const before = expandReplaceText(original, args.data as ReplaceTextArgs, parser.serializeBlocks ? (nodes) => parser.serializeBlocks!(nodes) : undefined)
  if (!before.ok) return error
  return `"${String(args.data.find).slice(0, 120)}" was in the document, but an earlier operation in this batch changed that text. Operations run in order: make one replaceText that does both changes, or find the text as the earlier operation left it.`
}

function coverFromFrontMatter(current: unknown, cover: NonNullable<UnderleafParseResult["cover"]>): Record<string, unknown> {
  return withoutEmpty({ ...(isRecord(current) ? current : {}), ...cover })
}

function hasPrintedTitle(state: NativeDocumentState, parsed: UnderleafParseResult): boolean {
  const current = isRecord(state.publishing.frontMatter) ? state.publishing.frontMatter.title : undefined
  return Boolean((typeof current === "string" && current.trim()) || parsed.frontMatter?.title?.trim())
}

function plainText(node: unknown): string {
  if (!isRecord(node)) return ""
  if (typeof node.text === "string") return node.text
  return Array.isArray(node.children) ? node.children.map(plainText).join("") : ""
}

/** Drop null, blank and empty-list fields so a partial update can remove them, and the result still validates. */
const COVER_TEXT_FIELDS = ["title", "author", "subject", "date", "college", "registrationNumber", "fontFamily"]
const COVER_PAGE_HINT = 'coverPage takes {enabled?, title?, author?, subject?, date?, college?, registrationNumber?, lines?: [{label, value}], variant?: "centered"|"minimal"|"academic", fontFamily?, logo?: "data:image/png;base64,..."}; null removes the cover.'

/** Reject cover fields the renderer would silently ignore. */
function coverPageIssue(cover: Record<string, unknown>): string | undefined {
  for (const [key, value] of Object.entries(cover)) {
    if (value === null) continue
    if (COVER_TEXT_FIELDS.includes(key)) { if (typeof value !== "string") return `coverPage.${key} must be a string. ${COVER_PAGE_HINT}`; continue }
    if (key === "enabled") { if (typeof value !== "boolean") return `coverPage.enabled must be true or false. ${COVER_PAGE_HINT}`; continue }
    if (key === "variant") { if (value !== "centered" && value !== "minimal" && value !== "academic") return `coverPage.variant must be centered, minimal or academic. ${COVER_PAGE_HINT}`; continue }
    if (key === "logo") { if (!safeCoverLogo(value)) return `coverPage.logo must be a PNG, JPEG, WebP, GIF or SVG image as a base64 data URL under 4 MB. ${COVER_PAGE_HINT}`; continue }
    if (key === "lines") {
      if (!Array.isArray(value) || !value.every((line) => isRecord(line) && typeof line.label === "string" && typeof line.value === "string")) return `coverPage.lines must be a list of {label, value} strings. ${COVER_PAGE_HINT}`
      continue
    }
    return `Unknown coverPage field "${key}". ${COVER_PAGE_HINT}`
  }
  return undefined
}

function withoutEmpty(value: Record<string, unknown>): Record<string, unknown> {
  const kept: Record<string, unknown> = {}
  for (const [key, field] of Object.entries(value)) {
    if (field === null || field === undefined) continue
    if (typeof field === "string" && !field.trim()) continue
    if (Array.isArray(field) && field.length === 0) continue
    kept[key] = field
  }
  return kept
}

/** Keep only the affiliations some author points at, renumbering the authors' indexes to match. */
function withoutUnusedAffiliations(frontMatter: Record<string, unknown>): Record<string, unknown> {
  const affiliations = Array.isArray(frontMatter.affiliations) ? frontMatter.affiliations : undefined
  if (!affiliations) return frontMatter
  const authors = Array.isArray(frontMatter.authors) ? frontMatter.authors : []
  const used = new Set<number>()
  for (const author of authors) if (isRecord(author) && Array.isArray(author.affiliations)) for (const index of author.affiliations) if (typeof index === "number") used.add(index)
  const kept = affiliations.map((_, index) => index).filter((index) => used.has(index))
  if (kept.length === affiliations.length) return frontMatter
  const renumber = new Map(kept.map((old, index) => [old, index]))
  const next: Record<string, unknown> = {
    ...frontMatter,
    authors: authors.map((author) => isRecord(author) && Array.isArray(author.affiliations)
      ? { ...author, affiliations: author.affiliations.map((index) => renumber.get(index as number) ?? index) }
      : author),
  }
  if (kept.length) next.affiliations = kept.map((index) => affiliations[index])
  else delete next.affiliations
  return next
}
