import type { Value } from "platejs"

/**
 * The persistence version stays at V2. This revision is deliberately a
 * content contract revision: it lets us make a clean break from aliases and
 * retired blocks without inventing another document container format.
 */
export const CURRENT_DOCUMENT_SCHEMA_REVISION = 2 as const

const TYPE_ALIASES: Record<string, string> = {
  paragraph: "p",
  image: "img",
  page_break: "pagebreak",
  chart: "barchart",
  footnote_definition: "footnoteDefinition",
  footnote_reference: "footnoteReference",
  math: "equation",
}

type RecordNode = Record<string, unknown>

function isRecord(value: unknown): value is RecordNode {
  return !!value && typeof value === "object" && !Array.isArray(value)
}

function label(text: string): RecordNode {
  return { type: "p", children: [{ text, bold: true }] }
}

/**
 * Upgrade a legacy Plate node into the canonical V2 vocabulary. This is used
 * only at a persistence boundary; the editor and Typst serializer never need
 * to retain legacy render branches.
 */
function migrateNode(value: unknown): unknown[] {
  // Migration must not turn malformed untrusted data into a valid document.
  // Preserve it so the strict persistence schema can report its exact path.
  if (!isRecord(value)) return [value]
  if (typeof value.text === "string") return [{ ...value }]

  if (typeof value.type !== "string") return [{ ...value }]
  const type = value.type
  const children = Array.isArray(value.children)
    ? value.children.flatMap(migrateNode)
    : value.children

  if (type === "problem") {
    if (!Array.isArray(children)) return [{ ...value, type: "callout", variant: "note", children }]
    const wrappers = children.filter(isRecord)
    const question = wrappers.filter((child) => child.type === "problem_question")
      .flatMap((child) => Array.isArray(child.children) ? child.children.flatMap(migrateNode) : [child.children])
    const solution = wrappers.filter((child) => child.type === "problem_solution")
      .flatMap((child) => Array.isArray(child.children) ? child.children.flatMap(migrateNode) : [child.children])
    const body = children.filter((child) => !isRecord(child) || (child.type !== "problem_question" && child.type !== "problem_solution"))
    const questionText = typeof value.question === "string" ? value.question : ""
    const solutionText = typeof value.solution === "string" ? value.solution : ""
    const number = typeof value.number === "string" && value.number.trim() ? ` ${value.number.trim()}` : ""
    const { number: _number, question: _question, solution: _solution, ...rest } = value
    return [{
      ...rest,
      type: "callout",
      variant: "note",
      children: [
        label(`Problem${number}`),
        ...question,
        ...(question.length === 0 && questionText ? [{ type: "p", children: [{ text: questionText }] }] : []),
        ...body,
        label("Solution"),
        ...solution,
        ...(solution.length === 0 && solutionText ? [{ type: "p", children: [{ text: solutionText }] }] : []),
      ],
    }]
  }

  if (type === "definition") {
    const title = typeof value.title === "string"
      ? value.title
      : typeof value.term === "string"
        ? value.term
        : "Definition"
    const definitionText = typeof value.definition === "string" ? value.definition : ""
    const { title: _title, term: _term, definition: _definition, ...rest } = value
    return [{
      ...rest,
      type: "callout",
      variant: "info",
      children: Array.isArray(children)
        ? [label(title), ...(definitionText ? [{ type: "p", children: [{ text: definitionText }] }] : []), ...children]
        : children,
    }]
  }

  // These containers had no semantics outside their retired parents. If a
  // malformed legacy document contains one at the top level, retain its text
  // instead of letting a dead wrapper escape the migration boundary.
  if (type === "problem_question" || type === "problem_solution" || type === "definition_title" || type === "definition_content") {
    return Array.isArray(children) ? children : [{ ...value, children }]
  }

  const canonicalType = TYPE_ALIASES[type] ?? type

  if (canonicalType === "equation" || canonicalType === "inline_equation") {
    let texExpression = typeof value.texExpression === "string"
      ? value.texExpression
      : typeof value.tex === "string"
        ? value.tex
        : typeof value.equation === "string"
          ? value.equation
          : typeof value.formula === "string"
            ? value.formula
            : typeof value.expression === "string"
              ? value.expression
              : ""

    if (!texExpression && Array.isArray(value.children)) {
      const texts: string[] = []
      for (const child of value.children) {
        if (isRecord(child) && typeof child.text === "string") {
          texts.push(child.text)
        }
      }
      texExpression = texts.join("")
    }

    return [{
      ...value,
      type: canonicalType,
      texExpression,
      children: [{ text: "" }],
    }]
  }

  return [{ ...value, type: canonicalType, children }]
}

export function migrateDocumentContent(value: unknown): Value {
  return (Array.isArray(value) ? value.flatMap(migrateNode) : []) as Value
}

/** Returns a fresh canonical document object without mutating the caller. */
export function migrateDocumentToCurrent(value: unknown): unknown {
  if (!isRecord(value)) return value
  return {
    ...value,
    schemaRevision: CURRENT_DOCUMENT_SCHEMA_REVISION,
    content: migrateDocumentContent(value.content),
  }
}
