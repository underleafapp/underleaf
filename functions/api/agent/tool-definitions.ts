import { AGENT_SKILL_IDS } from "../../../src/contracts/agent/skills"

const nodeSchema = {
  type: "object",
  properties: { id: { type: "string" }, type: { type: "string" }, children: { type: "array" } },
  required: ["id", "type", "children"],
  allOf: [{
    if: { properties: { type: { enum: ["equation", "inline_equation"] } } },
    then: { required: ["texExpression"], properties: { texExpression: { type: "string" } } },
  }],
  additionalProperties: true,
}

export const TOOL_DEFINITIONS = [
  { name: "readDocument", description: "Read bounded native Plate nodes by stable ID or range. Without ids, returns a small range from the manifest; use ids before editing. The result also includes title, publishing settings, and variables.", parameters: { type: "object", properties: { ids: { type: "array", items: { type: "string" }, maxItems: 20 }, offset: { type: "integer", minimum: 0, maximum: 500 }, limit: { type: "integer", minimum: 1, maximum: 20 } } } },
  { name: "insertNodes", description: "Insert one or more complete native Plate nodes before or after a top-level node, or append them. Every inserted node must use a fresh stable ID.", parameters: { type: "object", properties: { nodes: { type: "array", items: nodeSchema }, beforeId: { type: "string" }, afterId: { type: "string" } }, required: ["nodes"] } },
  { name: "replaceNode", description: "Replace one complete top-level native Plate node by stable ID. The replacement must retain that node ID and all required native fields.", parameters: { type: "object", properties: { nodeId: { type: "string" }, node: nodeSchema }, required: ["nodeId", "node"] } },
  { name: "removeNodes", description: "Remove top-level native Plate nodes by stable ID.", parameters: { type: "object", properties: { nodeIds: { type: "array", items: { type: "string" } } }, required: ["nodeIds"] } },
  { name: "moveNodes", description: "Move top-level native Plate nodes before or after another top-level node.", parameters: { type: "object", properties: { nodeIds: { type: "array", items: { type: "string" } }, beforeId: { type: "string" }, afterId: { type: "string" } }, required: ["nodeIds"] } },
  { name: "setTitle", description: "Set the document title.", parameters: { type: "object", properties: { title: { type: "string" } }, required: ["title"] } },
  { name: "setPublishing", description: "Merge document publishing settings used by the Typst PDF export.", parameters: { type: "object", properties: { publishing: { type: "object" } }, required: ["publishing"] } },
  { name: "setVariables", description: "Replace the document's named variables used during PDF compilation. Variable keys must be unique.", parameters: { type: "object", properties: { variables: { type: "array", items: { type: "object", properties: { key: { type: "string" }, value: { type: "string" } }, required: ["key", "value"] } } }, required: ["variables"] } },
  { name: "selectTemplate", description: "Apply a trusted native template to an empty document. Supported templates: blank, welcome, academic-report, technical-doc, simple-essay, lab-report.", parameters: { type: "object", properties: { templateId: { type: "string" } }, required: ["templateId"] } },
  { name: "listSkills", description: "List the small metadata catalog of trusted built-in document skills. Full instructions are available only through readSkill.", parameters: { type: "object", properties: {}, additionalProperties: false } },
  { name: "readSkill", description: "Load bounded instructions for one trusted built-in skill by stable ID. Unknown IDs are rejected.", parameters: { type: "object", properties: { skillId: { type: "string", enum: AGENT_SKILL_IDS, maxLength: 64 } }, required: ["skillId"], additionalProperties: false } },
  { name: "compileDocument", description: "Ask the client to compile the live native Plate document and return diagnostics.", parameters: { type: "object", properties: {} } },
  { name: "showChanges", description: "Summarize native Plate changes since this turn started.", parameters: { type: "object", properties: {} } },
  { name: "askUser", description: "Ask the user a clarifying question when the request is genuinely ambiguous.", parameters: { type: "object", properties: { question: { type: "string" }, options: { type: "array", items: { type: "string" } }, allowCustom: { type: "boolean" }, questionId: { type: "string" } }, required: ["question"] } },
  { name: "complete", description: "Finish after validating the requested native Plate edits. changesMade is checked against the actual staged document; if no edit was needed, pass an empty array and explicitly explain why in validation or message.", parameters: { type: "object", properties: { changesMade: { type: "array", items: { type: "string" } }, validation: { type: "string" }, message: { type: "string" } }, required: ["changesMade", "validation", "message"] } },
] as const

export const CONTROL_TOOL_NAMES = new Set(["askUser", "compileDocument", "complete"])

export const DOCUMENT_MUTATION_TOOL_NAMES = new Set([
  "insertNodes",
  "replaceNode",
  "removeNodes",
  "moveNodes",
  "setTitle",
  "setPublishing",
  "setVariables",
  "selectTemplate",
])
