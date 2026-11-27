import { z } from "zod"
import {
  AGENT_API_VERSION,
  MAX_DOCUMENT_READ_BYTES,
  MAX_DOCUMENT_READ_ITEMS,
  MAX_DOCUMENT_OPERATIONS,
} from "@underleaf/contracts/agent/operations"
import {
  CAPABILITY_MANIFEST_SCHEMA,
  type CapabilityManifest,
  type OperationCapability,
} from "@underleaf/contracts/agent/capabilities"
import { DOCUMENT_TARGET_KINDS, type DocumentTarget } from "@underleaf/contracts/agent/targets"
import { DOCUMENT_POLICY } from "@underleaf/contracts/config/policy"
import {
  NATIVE_DOCUMENT_OPERATION_ARGUMENT_SCHEMAS,
  NATIVE_DOCUMENT_OPERATION_NAMES,
  type NativeDocumentOperationName,
} from "@underleaf/document-core/operations"
import { ACADEMIC_AUTHORING_PROFILE } from "@underleaf/document-core/authoring"

const MAX_OPERATION_PAYLOAD_BYTES = DOCUMENT_POLICY.maxRequestBytes
const DEFAULT_TARGETS = DOCUMENT_TARGET_KINDS satisfies readonly DocumentTarget["kind"][]

interface OperationMetadata {
  description: string
  destructive: boolean
  inputExample: Record<string, unknown>
}

export interface RegisteredDocumentOperation extends OperationMetadata {
  id: NativeDocumentOperationName
  targets: readonly DocumentTarget["kind"][]
  mutates: true
  requiredCapabilities: readonly string[]
  maxPayloadBytes: number
  inputSchema: Readonly<Record<string, unknown>>
  argsSchema: (typeof NATIVE_DOCUMENT_OPERATION_ARGUMENT_SCHEMAS)[NativeDocumentOperationName]
}

const OPERATION_METADATA = {
  replaceDocumentState: { description: "Atomically replace the editable native state with a fully validated V2 snapshot while preserving document identity and timestamps.", destructive: true, inputExample: { state: { content: [{ id: "paragraph-id", type: "p", children: [{ text: "Replacement text" }] }], title: "Replaced document", publishing: {}, variables: [] } } },
  insertNodes: { description: "Insert validated native Plate elements at the document end or beside one stable node ID.", destructive: false, inputExample: { nodes: [{ id: "new-paragraph", type: "p", children: [{ text: "New paragraph" }] }] } },
  replaceNode: { description: "Replace one top-level native element while retaining its stable ID.", destructive: false, inputExample: { nodeId: "paragraph-id", node: { id: "paragraph-id", type: "p", children: [{ text: "Revised text" }] } } },
  replaceElement: { description: "Replace one native element at any depth while retaining its stable ID and type.", destructive: false, inputExample: { nodeId: "image-id", node: { id: "image-id", type: "img", url: "https://example.test/image.png", children: [{ text: "" }] } } },
  removeNodes: { description: "Remove one or more top-level native elements by stable ID.", destructive: true, inputExample: { nodeIds: ["paragraph-id"] } },
  removeElements: { description: "Remove native elements at any depth by stable ID while preserving table, list, and layout structure.", destructive: true, inputExample: { nodeIds: ["image-in-cell-id"] } },
  moveNodes: { description: "Move top-level native elements before or after another stable node ID, or to the document end.", destructive: false, inputExample: { nodeIds: ["paragraph-id"], afterId: "heading-id" } },
  setTitle: { description: "Set the document title (its name; also the printed front matter title when the document has one).", destructive: false, inputExample: { title: "Project notes" } },
  setPublishing: { description: "Set supported native publishing settings such as page layout, typography, and numbering. A frontMatter passed here replaces the whole front matter; use updatePublishing to change some fields.", destructive: false, inputExample: { publishing: { margin: "normal", pageNumbers: true } } },
  setVariables: { description: "Replace document variables with a validated unique-key list.", destructive: false, inputExample: { variables: [{ key: "audience", value: "reviewers" }] } },
  importBibtex: { description: "Import BibTeX into the document's single bibliography, creating it (style ieee) when absent. Maps entries to the bibliography vocabulary, converts LaTeX accents, and reports unmapped fields and key conflicts as diagnostics. Existing keys are kept unless onConflict is replace.", destructive: false, inputExample: { bibtex: "@article{smith2020, author = {Smith, Jane and Doe, John}, title = {A study of things}, journal = {Journal of Things}, year = {2020}}", onConflict: "skip" } },
  insertMarkdown: { description: "Insert blocks written in Underleaf Markdown (GFM plus $…$/$$…$$ math, ![caption](url), [^n] footnotes, {#id} block IDs, [@key] citations, @id cross-references, ```bibtex bibliography, ```underleaf {JSON node} for anything else) at the end or beside afterId/beforeId. Missing IDs are generated from the operationId; problems come back as diagnostics.", destructive: false, inputExample: { markdown: "## Results {#sec-results}\n\nAccuracy rose as shown in @tab-main [@smith2020, p. 4].\n\n$$\nE = mc^2\n$$ {#eq-energy}", afterId: "sec-method" } },
  replaceWithMarkdown: { description: "Replace a contiguous run of top-level nodes with blocks written in Underleaf Markdown (same grammar as insertMarkdown). Reusing a replaced node's {#id} keeps references to it valid.", destructive: true, inputExample: { nodeIds: ["intro-p1", "intro-p2"], markdown: "A single revised paragraph. {#intro-p1}" } },
  replaceText: { description: "Find and replace plain text across the document's text (paragraphs, headings, lists, table cells, captions, theorem bodies) and its front matter (title, subtitle, abstract), without reading or rewriting blocks. find must match exactly once (the error lists every match) unless all is true; nodeId limits the search to one block.", destructive: false, inputExample: { find: "3.1x lower latency", replace: "3.2x lower latency" } },
  updatePublishing: { description: "Change some publishing settings and keep the rest (setPublishing replaces them all). Pass the fields to change; frontMatter merges field by field, so {frontMatter: {abstract}} keeps the authors.", destructive: false, inputExample: { headingNumbering: "1", frontMatter: { abstract: "Revised abstract." } } },
  setText: { description: "Replace the text in one nested rich-text leaf addressed by its element ID and child-index path.", destructive: false, inputExample: { nodeId: "paragraph-id", path: [0], text: "Updated text" } },
  setTextMarks: { description: "Set or clear supported formatting marks on one nested rich-text leaf.", destructive: false, inputExample: { nodeId: "paragraph-id", path: [0], marks: { bold: true, italic: false } } },
  setElementProperties: { description: "Set or unset an allowlisted native property for a paragraph, list, table, code, math, media, chart, or footnote element.", destructive: false, inputExample: { nodeId: "paragraph-id", properties: { align: "center" } } },
  wrapTextInLink: { description: "Wrap a non-empty range in one rich-text leaf in a native link element.", destructive: false, inputExample: { nodeId: "paragraph-id", path: [0], start: 0, end: 4, linkId: "link-id", url: "https://example.test" } },
  unwrapLink: { description: "Remove a native link wrapper while preserving its text children.", destructive: false, inputExample: { linkId: "link-id" } },
  setTableCellContent: { description: "Replace native rich-text content in one table cell by row and cell index.", destructive: false, inputExample: { tableId: "table-id", rowIndex: 0, cellIndex: 0, content: [{ text: "Cell text" }] } },
  insertTableRow: { description: "Insert a structurally valid row with stable element IDs into a native table.", destructive: false, inputExample: { tableId: "table-id", index: 1, row: { id: "row-id", type: "tr", children: [{ id: "cell-id", type: "td", children: [{ text: "Cell" }] }] } } },
  removeTableRow: { description: "Remove one native table row by stable ID.", destructive: true, inputExample: { tableId: "table-id", rowId: "row-id" } },
  insertTableColumn: { description: "Insert one cell per row in a structurally consistent table without merged cells.", destructive: false, inputExample: { tableId: "table-id", index: 1, cells: [{ id: "header-cell", type: "th", children: [{ text: "Heading" }] }] } },
  removeTableColumn: { description: "Remove a native table column by index when the table has no merged cells.", destructive: true, inputExample: { tableId: "table-id", index: 0 } },
} satisfies Record<NativeDocumentOperationName, OperationMetadata>

/** Single source of operation descriptions, strict argument schemas, and limits for transports. */
function buildOperationRegistry(): Readonly<Record<NativeDocumentOperationName, RegisteredDocumentOperation>> {
  const registry = {} as Record<NativeDocumentOperationName, RegisteredDocumentOperation>
  for (const id of NATIVE_DOCUMENT_OPERATION_NAMES) {
    registry[id] = Object.freeze({
      ...OPERATION_METADATA[id],
      id,
      targets: DEFAULT_TARGETS,
      mutates: true,
      destructive: OPERATION_METADATA[id].destructive,
      requiredCapabilities: Object.freeze([] as string[]),
      maxPayloadBytes: MAX_OPERATION_PAYLOAD_BYTES,
      inputSchema: z.toJSONSchema(NATIVE_DOCUMENT_OPERATION_ARGUMENT_SCHEMAS[id], { unrepresentable: "any" }),
      argsSchema: NATIVE_DOCUMENT_OPERATION_ARGUMENT_SCHEMAS[id],
    })
  }
  return Object.freeze(registry)
}

export const OPERATION_REGISTRY = buildOperationRegistry()

export interface CapabilityManifestOptions {
  /** Report only the target adapters this runtime has actually wired. */
  supportedTargets?: readonly DocumentTarget["kind"][]
}

/** Build the shared manifest and restrict it to adapters the caller really exposes. */
export function createCapabilityManifest(options: CapabilityManifestOptions = {}): CapabilityManifest {
  const supportedTargets = new Set(options.supportedTargets ?? DEFAULT_TARGETS)
  const operations: OperationCapability[] = Object.values(OPERATION_REGISTRY)
    .map((operation) => ({
      id: operation.id,
      description: operation.description,
      targets: operation.targets.filter((target) => supportedTargets.has(target)),
      mutates: operation.mutates,
      destructive: operation.destructive,
      requiredCapabilities: [...operation.requiredCapabilities],
      maxPayloadBytes: operation.maxPayloadBytes,
      inputSchema: operation.inputSchema,
      inputExample: operation.inputExample,
    }))
    .filter((operation) => operation.targets.length > 0)

  return CAPABILITY_MANIFEST_SCHEMA.parse({
    apiVersion: AGENT_API_VERSION,
    document: {
      format: "UnderleafDocument",
      version: 2,
      schemaRevision: 2,
      maxNodes: DOCUMENT_POLICY.maxNodes,
      maxDepth: DOCUMENT_POLICY.maxDepth,
    },
    operations,
    limits: {
      maxBatchOperations: MAX_DOCUMENT_OPERATIONS,
      maxReadBytes: MAX_DOCUMENT_READ_BYTES,
      maxReadItems: MAX_DOCUMENT_READ_ITEMS,
    },
    authoring: ACADEMIC_AUTHORING_PROFILE,
  })
}
