import { BARCHART_NODE_DATA_SCHEMA, MERMAID_NODE_DATA_SCHEMA, NATIVE_ELEMENT_EDITABLE_PROPERTY_SCHEMAS, PLOT_NODE_DATA_SCHEMA, TERMINAL_NODE_DATA_SCHEMA } from "@underleaf/document-core/schema"
import { ENTRY_NODE_DATA_SCHEMA } from "@underleaf/document-core/entry"
import { compileExpression } from "@underleaf/document-core/function-expression"
import { DRAWING_SHAPES_SCHEMA, drawingShapeIssues, isShapeStroke, withCompiledShapes } from "@underleaf/document-core/drawing-shapes"
import type { CapturedFence } from "./underleaf-md-preprocess"
import { WRITABLE_ID, isRecord, type Json } from "./underleaf-md-shared"
import { fitShapesToGrid, graphAsFlowchart } from "./drawing-leniency"

/**
 * Readable fences for the visual blocks agents edit most: ```chart, ```plot and
 * ```drawing hold the block's fields as JSON (a drawing as its shapes, never
 * its stroke points), and ```mermaid holds the diagram source. The compact
 * codec still verifies every block round trips; ```entry holds a record
 * block's fields as JSON, with "kind" first; one that does not (a drawing
 * with hand-drawn ink, say) falls back to an `underleaf` fence.
 */

export type VisualFenceKind = "chart" | "plot" | "drawing" | "mermaid" | "terminal" | "entry"

interface Diagnostic { code: string; severity: "error" | "warning" | "info"; message: string }

const ID_IN_INFO = /\{#([^\s{}\\]{1,256})\}/
const ATTRIBUTE = /([A-Za-z][A-Za-z0-9]*)=("(?:[^"\\]|\\.)*"|[^\s"{}]+)/g
const STRUCTURAL = new Set(["id", "type", "children"])

/** One field per line, arrays of objects one item per line: readable and still plain JSON. */
function prettyFields(fields: Json): string {
  const lines = Object.entries(fields).map(([key, value]) => {
    if (Array.isArray(value) && value.length > 1 && value.every((item) => isRecord(item))) {
      return `  ${JSON.stringify(key)}: [\n${value.map((item) => `    ${JSON.stringify(item)}`).join(",\n")}\n  ]`
    }
    return `  ${JSON.stringify(key)}: ${JSON.stringify(value)}`
  })
  return `{\n${lines.join(",\n")}\n}`
}

function fieldsOf(node: Json, omit: readonly string[] = []): Json {
  return Object.fromEntries(Object.entries(node).filter(([key]) => !STRUCTURAL.has(key) && !omit.includes(key)))
}

function isEmptyVoidChildren(node: Json): boolean {
  const children = node.children
  return Array.isArray(children) && children.length === 1 && isRecord(children[0]) && children[0].text === "" && Object.keys(children[0]).length === 1
}

function fence(language: string, id: string, body: string, attributes = ""): string {
  const marker = body.includes("```") ? "~~~~" : "```"
  return `${marker}${language} {#${id}}${attributes}\n${body}\n${marker}`
}

/** The fence spelling of a chart, drawing or mermaid node, or null when it has none. */
export function visualBlockMarkdown(node: Json, id: string): string | null {
  if (!WRITABLE_ID.test(id) || !isEmptyVoidChildren(node)) return null
  switch (node.type) {
    case "barchart":
      return fence("chart", id, prettyFields(fieldsOf(node)))
    case "plot":
      return fence("plot", id, prettyFields(fieldsOf(node)))
    case "drawing": {
      // Only a drawing made entirely of shapes has a faithful shape spelling.
      if (!Array.isArray(node.shapes) || !Array.isArray(node.strokes) || !node.strokes.every(isShapeStroke)) return null
      return fence("drawing", id, prettyFields(fieldsOf(node, ["strokes"])))
    }
    case "entry": {
      const { kind, ...rest } = fieldsOf(node)
      return fence("entry", id, prettyFields({ kind, ...rest }))
    }
    case "mermaid":
    case "terminal": {
      if (typeof node.source !== "string") return null
      const extras = fieldsOf(node, ["source"])
      const attributes = Object.entries(extras).map(([key, value]) => ` ${key}=${JSON.stringify(value)}`).join("")
      if (/[\n\r]/.test(attributes)) return null
      return fence(node.type, id, node.source, attributes)
    }
    default:
      return null
  }
}

/** Entry fields are all text: a number (`"quantity": 2`, `"taxRate": 19`) is read as its digits, and `tags` written as a list as one comma-separated line. */
function entryStrings(value: unknown, depth: number): unknown {
  if (depth > 8) return value
  if (typeof value === "number") return Number.isInteger(value) && Math.abs(value) < 1e15 ? String(value) : String(value)
  if (Array.isArray(value)) return value.map((item) => entryStrings(item, depth + 1))
  if (!isRecord(value)) return value
  return Object.fromEntries(Object.entries(value).map(([key, item]) =>
    [key, key === "tags" && Array.isArray(item) && item.every((tag) => typeof tag === "string") ? item.join(", ") : entryStrings(item, depth + 1)]))
}

function codeFallback(fence: CapturedFence, language: string): Json {
  return { type: "code_block", lang: language, children: fence.body.split("\n").map((line) => ({ type: "code_line", children: [{ text: line }] })) }
}

function parseAttributes(info: string): Json {
  const attributes: Json = {}
  for (const match of info.replace(ID_IN_INFO, "").matchAll(ATTRIBUTE)) {
    const raw = match[2]!
    try { attributes[match[1]!] = JSON.parse(raw) } catch { attributes[match[1]!] = raw }
  }
  return attributes
}

/** Parse a ```chart, ```drawing or ```mermaid fence into its node. */
/**
 * Agents often copy the node's JSON shape into a fence ("type", "id", an empty "strokes"
 * list from node_schema). Those fields carry no information a fence lacks, so drop them
 * instead of rejecting the figure; an "id" names the block when the info string does not.
 */
/** A chart series as other libraries spell it: `name` for `label`, `values` / `y` for `data`. */
function seriesFields(series: unknown): unknown {
  if (!isRecord(series)) return series
  const next: Json = { ...series }
  if (typeof next.name === "string" && next.label === undefined) { next.label = next.name; delete next.name }
  for (const alias of ["values", "y", "points_y"]) if (Array.isArray(next[alias]) && next.data === undefined) { next.data = next[alias]; delete next[alias] }
  // A scatter series is its points; `data` is for the other chart types.
  if (Array.isArray(next.points) && next.data === undefined) next.data = []
  return next
}

const CHART_TYPES = new Set(["bar", "horizontalBar", "stackedBar", "line", "area", "scatter", "pie", "donut"])
const CHART_RENAMES: ReadonlyArray<readonly [string, string]> = [["xLabel", "xAxisLabel"], ["yLabel", "yAxisLabel"], ["categories", "labels"], ["series", "datasets"]]

function lenientFields(kind: "chart" | "drawing", body: Json): { fields: Json; id?: string } {
  const fields: Json = { ...body }
  const expected = kind === "chart" ? "barchart" : "drawing"
  if (fields.type === expected || (kind === "chart" && fields.type === "chart")) delete fields.type
  if (kind === "chart") {
    // Chart.js and Vega habits: `"type": "bar"`, `xLabel`, `categories`. Take what they clearly mean.
    for (const key of ["type", "kind"]) if (typeof fields[key] === "string" && CHART_TYPES.has(fields[key] as string) && fields.chartType === undefined) { fields.chartType = fields[key]; delete fields[key] }
    for (const [from, to] of CHART_RENAMES) if (fields[from] !== undefined && fields[to] === undefined) { fields[to] = fields[from]; delete fields[from] }
    for (const [from, to] of [["legend", "showLegend"], ["grid", "showGrid"]] as const) if (typeof fields[from] === "boolean" && fields[to] === undefined) { fields[to] = fields[from]; delete fields[from] }
    // Axis titles as objects (`"yAxis": {"title": "ms"}`), and series as {name, values}.
    for (const axis of ["x", "y"] as const) {
      const value = fields[`${axis}Axis`]
      const title = isRecord(value) ? value.title ?? value.label : undefined
      if (typeof title === "string" && fields[`${axis}AxisLabel`] === undefined) { fields[`${axis}AxisLabel`] = title; delete fields[`${axis}Axis`] }
    }
    if (Array.isArray(fields.datasets)) fields.datasets = fields.datasets.map(seriesFields)
  }
  if (Array.isArray(fields.children) && isEmptyVoidChildren({ children: fields.children })) delete fields.children
  if (kind === "drawing" && Array.isArray(fields.strokes) && fields.strokes.length === 0) delete fields.strokes
  const id = typeof fields.id === "string" && WRITABLE_ID.test(fields.id) ? fields.id : undefined
  if (id !== undefined) delete fields.id
  return { fields, ...(id === undefined ? {} : { id }) }
}

/** Info-string attributes every figure fence takes, as on Mermaid: `{#fig-a caption="…" width="60%"}`. The JSON body wins. */
const FIGURE_INFO_FIELDS = ["caption", "width"] as const

function infoDefaults(info: string): Json {
  const attributes = parseAttributes(info)
  return Object.fromEntries(FIGURE_INFO_FIELDS.filter((key) => typeof attributes[key] === "string").map((key) => [key, attributes[key]]))
}

/** Fields a fence's JSON may hold, per node type; anything else is kept but does nothing. */
const FENCE_FIELDS: Readonly<Record<"barchart" | "plot" | "drawing", ReadonlySet<string>>> = {
  barchart: new Set([...Object.keys(NATIVE_ELEMENT_EDITABLE_PROPERTY_SCHEMAS.barchart ?? {}), "colors"]),
  plot: new Set(Object.keys(NATIVE_ELEMENT_EDITABLE_PROPERTY_SCHEMAS.plot ?? {})),
  drawing: new Set(Object.keys(NATIVE_ELEMENT_EDITABLE_PROPERTY_SCHEMAS.drawing ?? {})),
}
/** The field an agent most likely meant, for the names they reach for from other charting libraries. */
const FIELD_HINTS: Readonly<Record<string, string>> = {
  x: "xMin and xMax", range: "xMin and xMax", domain: "xMin and xMax", xRange: "xMin and xMax", xrange: "xMin and xMax",
  yRange: "yMin and yMax", type: "chartType", kind: "chartType", data: "datasets", series: "datasets", categories: "labels",
  xLabel: "xAxisLabel", yLabel: "yAxisLabel", legend: "showLegend", grid: "showGrid", shape: "shapes", elements: "shapes",
}

function unknownFieldNote(kind: "chart" | "plot" | "drawing", node: Json): Diagnostic | undefined {
  const known = FENCE_FIELDS[node.type as "barchart" | "plot" | "drawing"]
  const unknown = Object.keys(node).filter((key) => key !== "type" && key !== "children" && !known?.has(key))
  if (!known || unknown.length === 0) return undefined
  const hints = unknown.map((key) => FIELD_HINTS[key] ? `${key} (use ${FIELD_HINTS[key]})` : key)
  return {
    code: "markdown-fence-field-unknown", severity: "warning",
    message: `The ${kind} fence has field${unknown.length === 1 ? "" : "s"} ${hints.join(", ")} that ${kind}s do not use, so ${unknown.length === 1 ? "it does" : "they do"} nothing. ${kind[0]!.toUpperCase()}${kind.slice(1)} fields: ${[...known].join(", ")}.`,
  }
}

export function parseVisualFence(kind: VisualFenceKind, captured: CapturedFence): { node: Json; id?: string; diagnostics: Diagnostic[] } {
  let id = ID_IN_INFO.exec(captured.info)?.[1]
  const defaults = kind === "mermaid" || kind === "terminal" || kind === "entry" ? {} : infoDefaults(captured.info)
  // Say so when an info attribute does nothing, rather than drop it quietly.
  const ignored = kind === "mermaid" || kind === "terminal" ? [] : Object.keys(parseAttributes(captured.info)).filter((key) => !(key in defaults))
  // An entry (stats, timeline) prints no caption; ignoring one needs no second write.
  const harmless = kind === "entry" && ignored.every((key) => key === "caption" || key === "width")
  const notes: Diagnostic[] = ignored.length ? [{
    code: "markdown-fence-attribute-ignored", severity: harmless ? "info" : "warning",
    message: `The ${kind} fence ignored ${ignored.map((key) => `${key}=`).join(", ")} in its info string${kind === "entry" ? "" : " (it takes caption= and width=)"}; put other fields in the JSON body.`,
  }] : []
  const withId = (node: Json) => {
    const unknown = kind === "chart" || kind === "plot" || kind === "drawing" ? unknownFieldNote(kind, node) : undefined
    return { node: { ...node, children: [{ text: "" }] }, ...(id === undefined ? {} : { id }), diagnostics: unknown ? [...notes, unknown] : notes }
  }
  // A refused figure keeps its id on the code block it becomes, so references to it still resolve.
  const keptId = id
  const reject = (message: string) => ({ node: codeFallback(captured, kind === "mermaid" || kind === "terminal" ? kind : "json"), ...(keptId === undefined ? {} : { id: keptId }), diagnostics: [{ code: "markdown-fence-invalid", severity: "error" as const, message }] })

  if (kind === "mermaid" || kind === "terminal") {
    const node: Json = { type: kind, ...parseAttributes(captured.info), source: captured.body }
    const parsed = (kind === "terminal" ? TERMINAL_NODE_DATA_SCHEMA : MERMAID_NODE_DATA_SCHEMA).safeParse(node)
    return parsed.success ? withId(node) : reject(`The ${kind} fence attributes are invalid: ${parsed.error.issues[0]?.message ?? "invalid"}; it was kept as a code block.`)
  }

  let body: unknown
  try { body = JSON.parse(captured.body) } catch (error) {
    return reject(`The ${kind} fence is not valid JSON (${error instanceof Error ? error.message : "parse error"}); it was kept as a code block.`)
  }
  if (kind === "drawing") {
    // A bare array is shorthand for { "shapes": [...] }.
    let fields: unknown = Array.isArray(body) ? { shapes: body } : body
    if (isRecord(fields)) { const lenient = lenientFields("drawing", fields); fields = lenient.fields; id ??= lenient.id }
    const flowchart = isRecord(fields) ? graphAsFlowchart(fields) : undefined
    if (flowchart !== undefined && isRecord(fields)) {
      const caption = typeof fields.caption === "string" ? { caption: fields.caption } : {}
      const drawn = withId({ type: "mermaid", ...defaults, ...caption, source: flowchart })
      return { ...drawn, diagnostics: [...drawn.diagnostics.filter((item) => item.code !== "markdown-fence-field-unknown"), { code: "drawing-graph-as-mermaid", severity: "info", message: "The drawing held nodes and edges, so it is drawn as a Mermaid flowchart (laid out automatically); write ```mermaid for diagrams like this." }] }
    }
    const fit = isRecord(fields) && Array.isArray(fields.shapes) ? fitShapesToGrid(fields.shapes) : undefined
    if (fit && isRecord(fields)) {
      fields = { ...fields, shapes: fit.shapes }
      notes.push({ code: "drawing-fitted-to-grid", severity: "info", message: `Some shapes were outside the 100 × 75 drawing grid, so the drawing was ${fit.scale < 1 ? `scaled to ${Math.round(fit.scale * 100)}% and ` : ""}moved onto it. Place shapes within x 0–100 and y 0–75.` })
    }
    if (!isRecord(fields)) return reject("The drawing fence must hold a shapes array or an object with \"shapes\"; it was kept as a code block.")
    const issue = drawingShapeIssues(fields.shapes)[0]
    if (issue || !DRAWING_SHAPES_SCHEMA.safeParse(fields.shapes).success) return reject(`The drawing fence is invalid: ${issue ?? "shapes is required"}; it was kept as a code block.`)
    if ("strokes" in fields || STRUCTURAL.has(Object.keys(fields).find((key) => STRUCTURAL.has(key)) ?? "")) {
      return reject("The drawing fence holds shapes, not strokes or node structure; it was kept as a code block.")
    }
    return withId(withCompiledShapes({ type: "drawing", ...defaults, ...fields, strokes: [] }))
  }
  if (kind === "plot") {
    if (!isRecord(body)) return reject("The plot fence must hold one JSON object with \"functions\"; it was kept as a code block.")
    const fields: Json = { ...body }
    if (fields.type === "plot") delete fields.type
    if (Array.isArray(fields.children) && isEmptyVoidChildren({ children: fields.children })) delete fields.children
    if (typeof fields.id === "string" && WRITABLE_ID.test(fields.id)) { id ??= fields.id; delete fields.id }
    if (Object.keys(fields).some((key) => STRUCTURAL.has(key))) return reject("The plot fence holds plot fields only (no id, type or children); put the ID in the fence info as {#id}.")
    // Shorthand: "functions": ["sin(x)", "x^2"].
    // "series" / "curves" holding functions (Chart.js and pgfplots habits) are the plot's functions.
    for (const alias of ["series", "curves", "functions_"]) {
      if (fields.functions === undefined && Array.isArray(fields[alias])) { fields.functions = fields[alias]; delete fields[alias] }
    }
    if (Array.isArray(fields.functions)) fields.functions = fields.functions.map((fn) => typeof fn === "string" ? { expression: fn } : fn)
    normalizePlotAliases(fields)
    noteAliases("plot", body, fields, notes)
    const node: Json = { type: "plot", ...defaults, ...fields }
    const parsed = PLOT_NODE_DATA_SCHEMA.safeParse(node)
    if (!parsed.success) return reject(`The plot fence is invalid: ${parsed.error.issues[0]?.path.join(".") ?? ""} ${parsed.error.issues[0]?.message ?? ""}; it was kept as a code block.`.replace(/\s+;/, ";"))
    const bad = (node.functions as Array<{ expression: string }>).map((fn) => [fn.expression, compileExpression(fn.expression)] as const).find(([, result]) => !result.ok)
    if (bad && !bad[1].ok) return reject(`The plot function "${bad[0]}" does not read: ${bad[1].error} It was kept as a code block.`)
    return withId(node)
  }
  if (kind === "entry") {
    if (!isRecord(body)) return reject("The entry fence must hold one JSON object of fields with a \"kind\"; it was kept as a code block.")
    const fields: Json = { ...body }
    if (fields.type === "entry") delete fields.type
    if (Array.isArray(fields.children) && isEmptyVoidChildren({ children: fields.children })) delete fields.children
    if (typeof fields.id === "string" && WRITABLE_ID.test(fields.id)) { id ??= fields.id; delete fields.id }
    if (Object.keys(fields).some((key) => STRUCTURAL.has(key))) return reject("The entry fence holds entry fields only (no id, type or children); put the ID in the fence info as {#id}.")
    const node: Json = { type: "entry", ...(entryStrings(fields, 0) as Json) }
    const parsed = ENTRY_NODE_DATA_SCHEMA.safeParse(node)
    return parsed.success
      ? withId(node)
      : reject(`The entry fence is invalid: ${parsed.error.issues[0]?.path.join(".") ?? ""} ${parsed.error.issues[0]?.message ?? ""}; it was kept as a code block.`.replace(/\s+;/, ";"))
  }
  if (!isRecord(body)) return reject("The chart fence must hold one JSON object of chart fields; it was kept as a code block.")
  const lenient = lenientFields("chart", body)
  noteAliases("chart", body, lenient.fields, notes)
  body = lenient.fields
  id ??= lenient.id
  if (!isRecord(body)) return reject("The chart fence must hold one JSON object of chart fields; it was kept as a code block.")
  if (Object.keys(body).some((key) => STRUCTURAL.has(key))) return reject("The chart fence holds chart fields only (no id, type or children); put the ID in the fence info as {#id}.")
  const node: Json = { type: "barchart", labels: [], datasets: [], ...defaults, ...body }
  const parsed = BARCHART_NODE_DATA_SCHEMA.safeParse(node)
  return parsed.success
    ? withId(node)
    : reject(`The chart fence is invalid: ${parsed.error.issues[0]?.path.join(".") ?? ""} ${parsed.error.issues[0]?.message ?? ""}; it was kept as a code block.`.replace(/\s+;/, ";"))
}

/** Field names in a fence body and its series items, for reporting what was read under another name. */
function fieldNames(body: Json): Set<string> {
  const names = new Set(Object.keys(body).filter((key) => !STRUCTURAL.has(key)))
  for (const list of ["datasets", "series", "functions", "curves"]) {
    if (Array.isArray(body[list])) for (const item of body[list]) if (isRecord(item)) for (const key of Object.keys(item)) names.add(`${list === "series" || list === "datasets" ? "series" : "function"}.${key}`)
  }
  return names
}

/** Say which fields were read under their Underleaf names, so no reinterpretation is silent. */
function noteAliases(kind: "chart" | "plot", written: unknown, read: Json, notes: Diagnostic[]): void {
  if (!isRecord(written)) return
  const [before, after] = [fieldNames(written), fieldNames(read)]
  const gone = [...before].filter((name) => !after.has(name))
  const added = [...after].filter((name) => !before.has(name))
  if (!gone.length) return
  const plain = (names: string[]) => names.map((name) => name.replace(/^(series|function)\./, "")).join(", ")
  notes.push({ code: "markdown-fence-fields-renamed", severity: "info", message: `The ${kind} fence's ${plain(gone)} ${gone.length === 1 ? "was" : "were"} read as ${plain(added) || "the matching fields"}. Write ${kind} fields with these names.` })
}

/**
 * Plot axis ranges in the shapes agents write by habit (`"x": {"min": 0, "max": 4}`,
 * `"xRange": [0, 4]`, `"domain": [0, 4]`) and `fn` / `expr` for a function's expression,
 * turned into the plot's own fields instead of a warning and a second write.
 */
function normalizePlotAliases(fields: Json): void {
  const range = (value: unknown): [number, number] | undefined => {
    if (Array.isArray(value) && value.length === 2 && value.every((item) => typeof item === "number")) return value as [number, number]
    if (isRecord(value) && typeof value.min === "number" && typeof value.max === "number") return [value.min, value.max]
    return undefined
  }
  for (const axis of ["x", "y"] as const) {
    const lower = `${axis}Min`, upper = `${axis}Max`
    for (const alias of [axis, `${axis}Range`, `${axis}Domain`, ...(axis === "x" ? ["domain"] : ["range"])]) {
      const found = range(fields[alias])
      if (!found) continue
      if (fields[lower] === undefined) fields[lower] = found[0]
      if (fields[upper] === undefined) fields[upper] = found[1]
      delete fields[alias]
    }
  }
  if (Array.isArray(fields.functions)) {
    fields.functions = fields.functions.map((fn) => {
      if (!isRecord(fn) || typeof fn.expression === "string") return fn
      const { fn: a, expr: b, f: c, ...rest } = fn
      const expression = [a, b, c].find((value) => typeof value === "string")
      return expression === undefined ? fn : { ...rest, expression }
    }).map((fn) => (isRecord(fn) && typeof fn.name === "string" && fn.label === undefined ? (({ name, ...rest }) => ({ ...rest, label: name }))(fn) : fn))
  }
}
