import {
  CANONICAL_ELEMENT_TYPES,
  CURRENT_DOCUMENT_SCHEMA_REVISION,
  CURRENT_DOCUMENT_VERSION,
  MAX_CONTENT_DEPTH,
  MAX_CONTENT_NODE_COUNT,
} from "@/editor/document/schema"
import { NODE_DEFINITION_REGISTRY } from "@/editor/document/node-definition-registry"
import type { DocumentToolName } from "./types"
import { APPLICATION_TOOL_DEFINITIONS } from "./application-definitions"
import type { FileApplicationToolName, UnderleafCapabilities } from "./application-types"

// Keep this contract lightweight: file-tools.ts imports editor, media, and
// import-pipeline modules and must not enter the runtime capability graph.
const FILE_TOOL_NAMES: FileApplicationToolName[] = [
  "previewDocumentImport",
  "readImportReview",
  "commitDocumentImport",
  "uploadDocumentImage",
]
const DOCUMENT_TOOL_NAMES: DocumentToolName[] = [
  "getDocumentContext",
  "readDocument",
  "applyDocumentChanges",
  "compileDocument",
  "showChanges",
  "undoDocumentChanges",
]

const MAX_FILE_BYTES = 8 * 1024 * 1024
const MAX_EXPORT_BYTES = 8 * 1024 * 1024
const IMPORT_REVIEW_LIFETIME_MS = 10 * 60 * 1000
const MAX_RETAINED_IMPORT_REVIEWS = 3

const REQUIRED_NODE_FIELDS: Record<string, string[]> = {
  equation: ["texExpression"],
  inline_equation: ["texExpression"],
  mermaid: ["source"],
  drawing: ["strokes"],
  barchart: ["labels", "datasets"],
  ref: ["target"],
  cite: ["keys"],
  bibliography: ["entries"],
}

/** Build schema guidance from the canonical node registry so it stays complete. */
export function buildUnderleafCapabilities(): UnderleafCapabilities {
  const familyTypes = new Map<string, string[]>()
  const nodes = NODE_DEFINITION_REGISTRY.map((definition) => {
    const family = definition.plugin.feature
    const grouped = familyTypes.get(family) ?? []
    grouped.push(definition.type)
    familyTypes.set(family, grouped)
    return {
      type: definition.type,
      family,
      read: definition.agent.read,
      insert: definition.agent.insert,
      replace: definition.agent.replace,
      remove: definition.agent.remove,
      move: definition.agent.move,
      export: {
        pdf: definition.exporter.typst,
        markdown: definition.exporter.markdown,
        html: definition.exporter.html,
        docx: definition.exporter.docx,
      },
    }
  })

  return {
    document: {
      format: "UnderleafDocument",
      version: CURRENT_DOCUMENT_VERSION,
      schemaRevision: CURRENT_DOCUMENT_SCHEMA_REVISION,
      topLevelNodeIdRequired: true,
      recursiveNodeIdsMustBeUnique: true,
      maxNodes: MAX_CONTENT_NODE_COUNT,
      maxDepth: MAX_CONTENT_DEPTH,
    },
    tools: {
      names: [...DOCUMENT_TOOL_NAMES, ...APPLICATION_TOOL_DEFINITIONS.map(({ name }) => name), ...FILE_TOOL_NAMES],
      exportFormats: ["pdf", "underleaf", "markdown", "html", "typst", "docx"],
      exportMaxBytes: MAX_EXPORT_BYTES,
      exportDownloadRequiresExplicitOptIn: true,
      fileWorkflowTools: [...FILE_TOOL_NAMES],
      import: {
        createNativeContentWith: "createDocument",
        acceptedFileFormats: ["pdf", "docx"],
        maxFileBytes: MAX_FILE_BYTES,
        localOcr: true,
        automaticCloudOcr: false,
        previewRequiredBeforeCommit: true,
        previewItemLimit: 40,
        readReviewPageSize: 20,
        reviewLifetimeMs: IMPORT_REVIEW_LIFETIME_MS,
        maxRetainedReviews: MAX_RETAINED_IMPORT_REVIEWS,
        otherFileFormats: "Use the app import UI; no file conversion is provided by these tools.",
      },
      imageUpload: {
        tool: "uploadDocumentImage",
        formats: ["png", "jpeg", "gif", "webp"],
        maxFileBytes: MAX_FILE_BYTES,
        insertsIntoEditor: false,
      },
    },
    nodeTypes: [...CANONICAL_ELEMENT_TYPES],
    nodeFamilies: [...familyTypes].map(([name, types]) => ({ name, types })),
    schemaGuide: {
      contentElement: { required: ["id", "type", "children"], children: "recursive Plate nodes" },
      textLeaf: { required: ["text"], marks: "optional boolean or string formatting fields" },
      requiredNodeFields: { ...REQUIRED_NODE_FIELDS },
      createIds: "createDocument generates stable unique IDs for element nodes from operationId",
      examples: {
        table: {
          type: "table",
          children: [{ type: "tr", children: [
            { type: "th", children: [{ text: "Name" }] },
            { type: "th", children: [{ text: "Status" }] },
          ] }],
        },
        codeBlock: {
          type: "code_block",
          lang: "ts",
          children: [{ type: "code_line", children: [{ text: "const answer = 42" }] }],
        },
        equation: { type: "equation", texExpression: "x^2 + y^2 = z^2", children: [{ text: "" }] },
        mermaid: { type: "mermaid", source: "flowchart LR\nA --> B", children: [{ text: "" }] },
        image: {
          type: "img",
          url: "<url returned by uploadDocumentImage>",
          children: [{ text: "" }],
        },
        chart: {
          type: "barchart",
          title: "Quarterly totals",
          labels: ["Q1", "Q2"],
          datasets: [{ label: "Revenue", data: [12, 18] }],
          children: [{ text: "" }],
        },
        reference: { type: "ref", target: "<id of a heading, equation, figure or table>", children: [{ text: "" }] },
        citation: { type: "cite", keys: ["smith2020"], locator: "p. 4", children: [{ text: "" }] },
        bibliography: {
          type: "bibliography",
          style: "ieee",
          entries: [{ key: "smith2020", type: "article", title: "A study of things", authors: ["Smith, Jane"], year: 2020, venue: "Journal of Things" }],
          children: [{ text: "" }],
        },
      },
    },
    nodes,
  }
}

export const UNDERLEAF_CAPABILITIES = buildUnderleafCapabilities()
