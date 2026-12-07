/** Compatibility exports for editor callers; schemas are owned by the document contract. */
export {
  BARCHART_NODE_DATA_SCHEMA,
  CUSTOM_NODE_DATA_SCHEMAS,
  DRAWING_NODE_DATA_SCHEMA,
  DRAWING_STROKE_SCHEMA,
  EQUATION_NODE_DATA_SCHEMA,
  MERMAID_NODE_DATA_SCHEMA,
  NODE_SPECIFIC_SCHEMAS,
  PLOT_NODE_DATA_SCHEMA,
  TERMINAL_NODE_DATA_SCHEMA,
  findNodeSchemaIssues,
  type NodeSchemaIssue,
} from "../../contracts/document/schema"
