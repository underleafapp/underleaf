import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { z } from "zod"
import { isMcpToolOffered, registerMcpTool, type McpToolContext } from "./common"

/**
 * Consolidated tools expose one `action` discriminator. The advertised schema is a compact,
 * permissive summary (it dominates `tools/list` size); every call is re-validated against the
 * exact strict per-action schema before any handler runs.
 */
export interface ActionDefinition<Schema extends z.ZodObject = z.ZodObject> {
  schema: Schema
  run: (input: z.output<Schema>, context: McpToolContext, signal?: AbortSignal) => unknown | Promise<unknown>
  readOnly?: boolean
  destructive?: boolean
  /** Short extra guidance appended to this action's signature in the tool description. */
  note?: string
}

export function action<Schema extends z.ZodObject>(definition: ActionDefinition<Schema>): ActionDefinition {
  return definition as unknown as ActionDefinition
}

/** Short, shared explanations for structured fields. Full detail lives in the guide resources. */
const FIELD_HINTS: Readonly<Record<string, string>> = {
  target: "{kind:'cloud',profile,documentId}|{kind:'local',path}",
  scope: "{kind:'cloud',profile}|{kind:'local',rootPath}",
  destination: "{kind:'cloud',profile}|{kind:'local',path}",
  localTarget: "{kind:'local',path}",
  cloudTarget: "{kind:'cloud',profile,documentId}",
  expectedRevision: "Observed revision: cloud {revision,serverVersion}; local {fileDigest}; live {revision}",
  document: "Full UnderleafDocument V2 value",
  definition: "{title,description?,state}",
  operations: "[{name,args}]; see underleaf://guide/operations",
  variables: "[{key,value}]",
  publishing: "Publishing settings object",
  spec: "Built-in spec id or {id,name,page?,type?,length?,structure?,integrity?}",
  createAt: "{profile}",
}

type Compact =
  | { kind: "string" | "number" | "boolean" | "object" | "array" | "unknown" }
  | { kind: "enum"; values: readonly (string | number)[] }
  | { kind: "const"; value: string | number | boolean }

function compact(schema: z.ZodType): Compact {
  let json: Record<string, unknown>
  try {
    json = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as Record<string, unknown>
  } catch {
    return { kind: "unknown" }
  }
  if (json.const !== undefined && ["string", "number", "boolean"].includes(typeof json.const)) return { kind: "const", value: json.const as string | number | boolean }
  if (Array.isArray(json.enum)) return { kind: "enum", values: json.enum as (string | number)[] }
  switch (json.type) {
    case "string": return { kind: "string" }
    case "number": case "integer": return { kind: "number" }
    case "boolean": return { kind: "boolean" }
    case "array": return { kind: "array" }
    case "object": return { kind: "object" }
    default: return { kind: json.anyOf || json.oneOf ? "object" : "unknown" }
  }
}

function toZod(entry: Compact, hint: string | undefined): z.ZodType {
  let schema: z.ZodType
  switch (entry.kind) {
    case "string": schema = z.string(); break
    case "number": schema = z.number(); break
    case "boolean": schema = z.boolean(); break
    case "array": schema = z.array(z.unknown()); break
    case "object": schema = z.looseObject({}); break
    case "enum": schema = z.enum(entry.values.map(String) as [string, ...string[]]); break
    case "const": schema = z.literal(entry.value); break
    default: schema = z.unknown()
  }
  return hint ? schema.describe(hint) : schema
}

/** Enum values and literal constants must be discoverable from the description alone. */
function signatureDetail(entry: Compact): string {
  if (entry.kind === "enum" && entry.values.length <= 8) return `:${entry.values.join("|")}`
  if (entry.kind === "const") return `=${JSON.stringify(entry.value)}`
  return ""
}

function isOptional(schema: z.ZodType): boolean {
  return schema.safeParse(undefined).success
}

interface FieldSummary {
  compacts: Compact[]
  requiredIn: number
  appearsIn: number
}

export function buildAdvertisement(summary: string, actions: Readonly<Record<string, ActionDefinition>>) {
  const names = Object.keys(actions)
  const fields = new Map<string, FieldSummary>()
  const signatures: string[] = []
  const bySignature = new Map<string, string>()
  for (const name of names) {
    const definition = actions[name]!
    const parts: string[] = []
    for (const [field, value] of Object.entries(definition.schema.shape as Record<string, z.ZodType>)) {
      const optional = isOptional(value)
      const summary = compact(value)
      parts.push(`${field}${optional ? "?" : ""}${signatureDetail(summary)}`)
      const entry = fields.get(field) ?? { compacts: [], requiredIn: 0, appearsIn: 0 }
      entry.compacts.push(summary)
      entry.appearsIn += 1
      if (!optional) entry.requiredIn += 1
      fields.set(field, entry)
    }
    const signature = `${name}{${parts.join(",")}}`
    bySignature.set(name, signature)
    signatures.push(`${signature}${definition.note ? ` (${definition.note})` : ""}`)
  }
  const shape: Record<string, z.ZodType> = {
    action: z.enum(names as [string, ...string[]]).describe("Operation to perform; fields per action are listed in the tool description."),
  }
  for (const [field, entry] of fields) {
    const first = JSON.stringify(entry.compacts[0])
    const consistent = entry.compacts.every((candidate) => JSON.stringify(candidate) === first)
    const hint = FIELD_HINTS[field]
    const base = toZod(consistent ? entry.compacts[0]! : { kind: "unknown" }, hint)
    shape[field] = entry.requiredIn === names.length ? base : base.optional()
  }
  return {
    schema: z.looseObject(shape),
    description: `${summary} Actions: ${signatures.join(" ")}`,
    signatures: bySignature,
  }
}

/** Read-only actions from every noun share one tool so approval prompts only guard mutations. */
const readBuckets = new WeakMap<McpServer, Record<string, ActionDefinition>>()

export interface ActionToolOptions {
  /**
   * Read-only actions are served by the shared read tool as `${readPrefix}_${action}`. Defaults to the
   * tool name without its `underleaf_` prefix; an empty prefix keeps the bare action name.
   */
  readPrefix?: string
}

export const READ_TOOL_NAME = "underleaf_read"

/** Register the single read-only tool collecting every action registered with `readOnly: true`. */
export function registerReadTool(server: McpServer, context: McpToolContext): void {
  const bucket = readBuckets.get(server)
  if (!bucket || Object.keys(bucket).length === 0) return
  registerActionTool(server, context, READ_TOOL_NAME,
    "Read-only: never changes documents, settings or files. Discover capabilities, list and read documents, history, assets, templates, import reviews, jobs and auth status. Mutations live in the other underleaf_* tools and need the revision returned by document_read.",
    bucket, { split: false })
  readBuckets.delete(server)
}

/** Register one tool whose `action` selects among strictly validated operations. */
export function registerActionTool(
  server: McpServer,
  context: McpToolContext,
  name: string,
  summary: string,
  allActions: Readonly<Record<string, ActionDefinition>>,
  options: ActionToolOptions & { split?: boolean } = {},
): void {
  if (!isMcpToolOffered(server, name)) return
  let actions = allActions
  if (options.split !== false) {
    const prefix = options.readPrefix ?? name.replace(/^underleaf_/, "")
    const bucket = readBuckets.get(server) ?? {}
    const mutating: Record<string, ActionDefinition> = {}
    for (const [key, definition] of Object.entries(allActions)) {
      if (definition.readOnly === true) {
        const readKey = prefix ? `${prefix}_${key}` : key
        if (bucket[readKey]) throw new Error(`Duplicate read action ${readKey}`)
        bucket[readKey] = definition
      } else mutating[key] = definition
    }
    readBuckets.set(server, bucket)
    if (Object.keys(mutating).length === 0) return
    actions = mutating
  }
  const names = Object.keys(actions)
  const variants = names.map((key) => (actions[key]!.schema as z.ZodObject).safeExtend({ action: z.literal(key) }))
  const union = z.discriminatedUnion("action", variants as unknown as [typeof variants[number], ...typeof variants])
  const strict = z.unknown().superRefine((value, issues) => {
    const selected = value !== null && typeof value === "object" ? (value as { action?: unknown }).action : undefined
    if (typeof selected !== "string" || !names.includes(selected)) {
      issues.addIssue({ code: "custom", path: ["action"], message: `action must be one of: ${names.join(", ")}`, fatal: true })
    }
  }).pipe(union)
  const advertisement = buildAdvertisement(summary, actions)
  const readOnly = names.every((key) => actions[key]!.readOnly === true)
  const destructive = !readOnly && names.some((key) => actions[key]!.destructive === true)
  registerMcpTool(
    server,
    context,
    name,
    advertisement.description,
    strict,
    (input, toolContext, signal) => {
      const { action: selected, ...rest } = input as { action: string } & Record<string, unknown>
      const definition = actions[selected]!
      return definition.run(rest as never, toolContext, signal)
    },
    { readOnlyHint: readOnly, destructiveHint: destructive, openWorldHint: false },
    advertisement.schema,
    (input) => {
      const selected = input !== null && typeof input === "object" ? (input as { action?: unknown }).action : undefined
      if (typeof selected === "string" && advertisement.signatures.has(selected)) {
        return `Fields for action ${selected}: ${advertisement.signatures.get(selected)} (name? = optional).`
      }
      return `Valid actions: ${names.join(", ")}.`
    },
  )
}

/** Register a single-purpose tool using the same compact advertised schema. */
export function registerSimpleTool(
  server: McpServer,
  context: McpToolContext,
  name: string,
  summary: string,
  definition: ActionDefinition,
): void {
  const advertisement = buildAdvertisement(summary, { run: definition })
  const { action: _action, ...shape } = advertisement.schema.shape
  void _action
  registerMcpTool(
    server,
    context,
    name,
    advertisement.description.replace(" Actions: run{", " Fields: {"),
    definition.schema,
    definition.run,
    { readOnlyHint: definition.readOnly === true, destructiveHint: definition.readOnly !== true && definition.destructive !== false, openWorldHint: false },
    z.looseObject(shape),
  )
}
