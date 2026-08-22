import type { Session } from "./types"
import { BLOCK_DATA_FIELDS, BLOCK_TYPES, TEMPLATES } from "./types"

// ─── JSON Schema Definitions ───────────────────────────────────────────

const typedBlockSchema = {
  type: "object",
  properties: {
    id: { type: "string" },
    type: { type: "string", enum: [...BLOCK_TYPES] },
    name: { type: "string" },
    disabled: { type: "boolean" },
    data: { type: "object" },
  },
  required: ["type", "data"],
}

const blockDataSchema = { type: "object" }

export const TOOL_DEFINITIONS = [
  {
    name: "setBlocks",
    description: "Replace all blocks with a new set. Use for brand-new documents only.",
    parameters: {
      type: "object",
      properties: {
        reasoning: { type: "string" },
        blocks: { type: "array", items: typedBlockSchema },
      },
      required: ["reasoning", "blocks"],
    },
  },
  {
    name: "addBlock",
    description: "Append a new block at the end of the document.",
    parameters: {
      type: "object",
      properties: {
        reasoning: { type: "string" },
        type: { type: "string", enum: [...BLOCK_TYPES] },
        name: { type: "string" },
        disabled: { type: "boolean" },
        data: blockDataSchema,
      },
      required: ["reasoning", "type", "data"],
    },
  },
  {
    name: "insertBlock",
    description: "Insert a new block before or after an existing block.",
    parameters: {
      type: "object",
      properties: {
        reasoning: { type: "string" },
        type: { type: "string", enum: [...BLOCK_TYPES] },
        targetBlockId: { type: "string", description: "The ID of the existing block to insert before/after" },
        position: { type: "string", enum: ["before", "after"] },
        name: { type: "string" },
        disabled: { type: "boolean" },
        data: blockDataSchema,
      },
      required: ["reasoning", "type", "targetBlockId", "data"],
    },
  },
  {
    name: "updateBlock",
    description: "Update fields of a block by ID.",
    parameters: {
      type: "object",
      properties: {
        reasoning: { type: "string" },
        blockId: { type: "string", description: "The ID of the block to update" },
        name: { type: "string", description: "New display name for the block" },
        disabled: { type: "boolean", description: "Whether to exclude this block from PDF compilation" },
        data: blockDataSchema,
      },
      required: ["reasoning", "blockId", "data"],
    },
  },
  {
    name: "patchBlockContent",
    description: "Search-and-replace text inside a block without rewriting the whole thing.",
    parameters: {
      type: "object",
      properties: {
        reasoning: { type: "string" },
        blockId: { type: "string" },
        targetText: { type: "string" },
        replacementText: { type: "string" },
        field: { type: "string" },
      },
      required: ["reasoning", "blockId", "targetText", "replacementText"],
    },
  },
  {
    name: "removeBlock",
    description: "Remove a block by ID.",
    parameters: {
      type: "object",
      properties: { blockId: { type: "string" } },
      required: ["blockId"],
    },
  },
  {
    name: "reorderBlocks",
    description: "Reorder blocks. Provide ALL block IDs in the desired order. Call readBlocks() first to get all IDs.",
    parameters: {
      type: "object",
      properties: { blockIds: { type: "array", items: { type: "string" } } },
      required: ["blockIds"],
    },
  },
  {
    name: "setTitle",
    description: "Set the document title.",
    parameters: {
      type: "object",
      properties: { title: { type: "string" } },
      required: ["title"],
    },
  },
  {
    name: "setPdfOption",
    description: "Set one or more PDF formatting options. Pass a single key/value pair, or use 'options' to set multiple at once.",
    parameters: {
      type: "object",
      properties: {
        key: { type: "string", description: "Single option key (use with 'value')" },
        value: { type: "string", description: "Single option value (will be cast if boolean or number)" },
        options: { type: "object", description: "Multiple options as key-value pairs. Use instead of key+value when setting several at once. e.g. {\"pageNumbers\":\"true\",\"header\":\"My Header\"}" },
      },
    },
  },
  {
    name: "setCover",
    description: "Create, update, enable, or disable the document's cover page (NOT a block — a document-level setting rendered before all blocks). Pass only the fields to change; call with enabled:false to remove the cover page.",
    parameters: {
      type: "object",
      properties: {
        enabled: { type: "boolean", description: "Whether the cover page is included in the PDF" },
        title: { type: "string" },
        author: { type: "string" },
        subject: { type: "string" },
        date: { type: "string", description: "Date text, e.g. 'January 2026' or {{currentDate}}" },
        college: { type: "string" },
        registrationNumber: { type: "string" },
        lines: {
          type: "array",
          description: "Custom label/value lines (max 20)",
          items: {
            type: "object",
            properties: { label: { type: "string" }, value: { type: "string" } },
            required: ["label", "value"],
          },
        },
        variant: { type: "string", enum: ["centered", "minimal", "academic"] },
      },
    },
  },
  {
    name: "selectTemplate",
    description: "Select a template and populate the document with its block presets. For INITIALIZING brand-new documents ONLY.",
    parameters: {
      type: "object",
      properties: {
        templateId: { type: "string", enum: ["lab-report", "research-paper", "resume", "thesis-chapter", "custom"] },
      },
      required: ["templateId"],
    },
  },
  {
    name: "compileDocument",
    description: "Compile the document to check for Typst compilation errors. Call after making significant changes.",
    parameters: {
      type: "object",
      properties: { reasoning: { type: "string" } },
      required: ["reasoning"],
    },
  },
  {
    name: "showChanges",
    description: "Show what has changed since the start of this turn: blocks added, removed, modified, or reordered. Call to verify changes before completing.",
    parameters: {
      type: "object",
      properties: {
        reasoning: { type: "string" },
      },
      required: ["reasoning"],
    },
  },
  {
    name: "readBlocks",
    description: "Read multiple blocks at once. Use with no filters to get all block IDs and summaries.",
    parameters: {
      type: "object",
      properties: {
        ids: { type: "array", items: { type: "string" } },
        type: { type: "string" },
        search: { type: "string" },
      },
    },
  },
  {
    name: "readBlock",
    description: "Read a single block's full content by ID. Prefer readBlocks() to inspect multiple blocks.",
    parameters: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
    },
  },
  {
    name: "askUser",
    description: "Ask the user a question. Use to present plans for approval or request clarification. Never use for already-approved requests.",
    parameters: {
      type: "object",
      properties: {
        question: { type: "string" },
        options: { type: "array", items: { type: "string" } },
        allowCustom: { type: "boolean" },
        questionId: { type: "string", description: "Unique ID for this question. Auto-generated if not provided." },
      },
      required: ["question"],
    },
  },
  {
    name: "complete",
    description: "Finalize with self-validation. Call when 100% finished.",
    parameters: {
      type: "object",
      properties: {
        changesMade: { type: "array", items: { type: "string" } },
        validation: { type: "string" },
        message: { type: "string" },
      },
      required: ["changesMade", "validation", "message"],
    },
  },
]

// ─── Default Data ──────────────────────────────────────────────────────

function getDefaultData(type: string): Record<string, unknown> {
  switch (type) {
    case "heading":
      return { text: "", level: 1, variant: "plain" }
    case "paragraph":
      return { content: "", alignment: "left" }
    case "section":
      return { heading: "", content: "", variant: "", level: 1 }
    case "code":
      return { language: "python", code: "", variant: "" }
    case "image":
      return { file: null, preview: "", caption: "", width: "100%", alignment: "center", borderRadius: 0 }
    case "problem":
      return { number: 1, question: "", solution: "", variant: "" }
    case "table":
      return { caption: "", headers: ["", "", ""], rows: [["", "", ""], ["", "", ""], ["", "", ""]], showHeader: true, variant: "" }
    case "toc":
      return { title: "Table of Contents" }
    case "appendix":
      return { title: "", content: "" }
    case "hr":
      return { variant: "" }
    case "pagebreak":
      return {}
    case "math":
      return { equation: "", isBlock: true, caption: "" }
    case "barchart":
      return { title: "", labels: ["A", "B", "C"], datasets: [{ label: "Dataset", data: [1, 2, 3] }], caption: "", colors: ["#3B82F6", "#EF4444", "#22C55E"], alignment: "center", barBorderRadius: 1, showValues: false }
    case "mermaid":
      return { source: "flowchart LR\n  A[Start] --> B{Decision}\n  B -->|Yes| C[Continue]", caption: "", alignment: "center", width: "100%", theme: "default" }
    case "drawing":
      return { strokes: [], caption: "", alignment: "center", width: "100%" }
    case "callout":
      return { content: "", variant: "info" }
    case "blockquote":
      return { quote: "", citation: "", variant: "bordered" }
    case "definition":
      return { term: "", definition: "", variant: "inline" }
    case "contact":
      return { name: "", title: "", email: "", phone: "", location: "", links: [], layout: "horizontal" }
    case "experience":
      return { company: "", location: "", role: "", startDate: "", endDate: "", isCurrent: false, description: "", bullets: [""], technologies: [] }
    case "education":
      return { school: "", degree: "", field: "", startDate: "", endDate: "", gpa: "", honors: "", relevantCoursework: "" }
    case "project":
      return { name: "", role: "", url: "", description: "", technologies: [], bullets: [""], startDate: "", endDate: "" }
    case "shape":
      return { shapeType: "rect", width: "100%", height: "50pt", fill: "", stroke: "#000000", strokeWidth: 1 }
    case "list":
      return { ordered: false, items: [""], start: 1 }
    case "footnote":
      return { content: "", label: "" }
    case "ref":
      return { target: "", supplement: "" }
    case "bibliography":
      return { title: "References", entries: [] }
    default:
      return {}
  }
}

// ─── Deep Structural Validation ────────────────────────────────────────

const SINGLETON_BLOCK_TYPES = new Set(["toc", "bibliography", "appendix"])

function validateBlockContentDeep(type: string, data: Record<string, unknown>, name?: string, index?: number): string | null {
  const label = name || `${type} block${index !== undefined ? ` #${index + 1}` : ""}`

  switch (type) {
    case "table": {
      const headers = data.headers as string[] | undefined
      const rows = data.rows as string[][] | undefined
      const colCount = headers?.length || (rows?.[0]?.length || 0)
      if (headers && rows) {
        for (let i = 0; i < rows.length; i++) {
          if (rows[i].length !== colCount) {
            return `${label}: Row ${i + 1} has ${rows[i].length} columns but expected ${colCount}. All rows must have the same number of columns as headers.`
          }
        }
      }
      break
    }
    case "barchart": {
      const labels = data.labels as string[] | undefined
      const datasets = data.datasets as Array<{ label?: string; data?: number[] }> | undefined
      if (labels && datasets) {
        for (let i = 0; i < datasets.length; i++) {
          const ds = datasets[i]
          if (typeof ds.label !== "string" || !ds.label.trim()) {
            return `${label}: Dataset ${i + 1} is missing a non-empty "label" (series name). Every dataset must be { label: string, data: number[] }.`
          }
          if (ds.data && ds.data.length !== labels.length) {
            return `${label}: Dataset "${ds.label || i}" has ${ds.data.length} data points but expected ${labels.length} (matching labels).`
          }
        }
      }
      break
    }
    case "code": {
      const code = data.code as string | undefined
      const language = data.language as string | undefined
      if (code && code.length > 50000) {
        return `${label}: Code block is ${code.length.toLocaleString()} characters. Maximum is 50,000.`
      }
      const validLanguages = ["python", "js", "ts", "java", "cpp", "c", "go", "rust", "bash", "sql", "html", "css"]
      if (language && language !== "" && !validLanguages.includes(language)) {
        return `${label}: Unknown language "${language}". Valid options: ${validLanguages.join(", ")}`
      }
      break
    }
    case "heading": {
      const level = data.level as number | undefined
      if (level !== undefined && (level < 1 || level > 6)) {
        return `${label}: Heading level must be 1-6, got ${level}.`
      }
      break
    }
    case "section": {
      const level = data.level as number | undefined
      if (level !== undefined && (level < 1 || level > 6)) {
        return `${label}: Section level must be 1-6, got ${level}.`
      }
      break
    }
    case "image": {
      const borderRadius = data.borderRadius as number | undefined
      if (borderRadius !== undefined && (borderRadius < 0 || borderRadius > 50)) {
        return `${label}: borderRadius must be 0-50, got ${borderRadius}.`
      }
      break
    }
    case "math": {
      const equation = data.equation as string | undefined
      if (equation && equation.length > 5000) {
        return `${label}: Math equation is ${equation.length.toLocaleString()} characters. Maximum is 5,000.`
      }
      break
    }
    case "mermaid": {
      const source = data.source as string | undefined
      if (source === undefined || !String(source).trim()) {
        return `${label}: Mermaid diagram source is empty. Provide valid Mermaid syntax.`
      }
      if (String(source).length > 10000) {
        return `${label}: Mermaid diagram source is ${String(source).length.toLocaleString()} characters. Maximum is 10,000.`
      }
      break
    }
    case "drawing": {
      const strokes = data.strokes
      // Omitted strokes mean a blank canvas the user fills in — valid.
      if (strokes === undefined) break
      if (!Array.isArray(strokes)) {
        return `${label}: Drawing strokes must be an array.`
      }
      if (strokes.length > 2000) {
        return `${label}: Drawing has ${strokes.length.toLocaleString()} strokes. Maximum is 2,000.`
      }
      // Structural checks mirror the client schema (lib/drawing.ts and
      // validation.ts) so an agent-emitted drawing can never fail the
      // document's own validation at compile time.
      let totalPoints = 0
      for (const s of strokes) {
        if (typeof s !== "object" || s === null) {
          return `${label}: Every stroke must be an object.`
        }
        const stroke = s as Record<string, unknown>
        if (typeof stroke.id !== "number" || !Number.isFinite(stroke.id)) {
          return `${label}: Every stroke needs a numeric id.`
        }
        if (typeof stroke.pen !== "string" || typeof stroke.color !== "string") {
          return `${label}: Every stroke needs pen and color strings.`
        }
        if (typeof stroke.size !== "number" || !Number.isFinite(stroke.size) || typeof stroke.opacity !== "number" || !Number.isFinite(stroke.opacity)) {
          return `${label}: Every stroke needs numeric size and opacity.`
        }
        if (!Array.isArray(stroke.points) || stroke.points.length === 0) {
          return `${label}: Every stroke needs at least one point.`
        }
        for (const pt of stroke.points) {
          if (!Array.isArray(pt) || pt.length < 2 || typeof pt[0] !== "number" || !Number.isFinite(pt[0]) || typeof pt[1] !== "number" || !Number.isFinite(pt[1])) {
            return `${label}: Stroke points must be [x, y] number pairs.`
          }
          if (pt.length > 2 && (typeof pt[2] !== "number" || !Number.isFinite(pt[2]))) {
            return `${label}: Stroke point pressure must be a number.`
          }
          totalPoints++
        }
        if (totalPoints > 200000) {
          return `${label}: Drawing has too many points total. Maximum is 200,000.`
        }
      }
      break
    }
  }

  return null
}

function validateStructuralConstraints(blocks: any[]): string | null {
  // Check singleton block types appear at most once
  const typeCounts = new Map<string, number>()
  for (const b of blocks) {
    const t = b?.type
    if (!t) continue
    typeCounts.set(t, (typeCounts.get(t) || 0) + 1)
  }
  for (const singletonType of SINGLETON_BLOCK_TYPES) {
    const count = typeCounts.get(singletonType) || 0
    if (count > 1) {
      return `Document has ${count} ${singletonType} blocks. Only one ${singletonType} block is allowed.`
    }
  }

  // Check pagebreak is not first or last
  if (blocks.length > 2) {
    if (blocks[0]?.type === "pagebreak") {
      return "Document should not start with a page break."
    }
    if (blocks[blocks.length - 1]?.type === "pagebreak") {
      return "Document should not end with a page break."
    }
  }

  return null
}

// ─── Validation ────────────────────────────────────────────────────────

function validateNoEscapedNewlines(blocks: any[]) {
  for (const block of blocks) {
    if (!block || !block.data) continue
    if (block.type === "code" && typeof block.data.code === "string") {
      const code = block.data.code
      if (!code.includes('\n') && code.includes('\\n') && code.length > 50) {
        throw new Error("SYSTEM ERROR: The code block contains literal '\\n' text sequences instead of actual line breaks. You MUST write code as a real multiline string with actual newlines, not '\\n' escape sequences. Fix the code block by replacing all '\\n' with actual newlines.")
      }
    }
  }
}

function validateMathEquation(equation: string, blockLabel: string): void {
  if (!equation || !equation.trim()) return

  const latexPatterns = [
    { pattern: /\\\\[a-zA-Z]+/, hint: "Use Typst math syntax (e.g. 'frac(a,b)' not '\\frac{a}{b}', 'sum_(i=1)^n' not '\\sum_{i=1}^{n}')" },
    { pattern: /\\\(|\\\)/, hint: "Use $...$ for inline math, not \\(...\\)" },
    { pattern: /\\\[|\\\]/, hint: "Use $...$ or $$...$$ for display math, not \\[...\\]" },
    { pattern: /\\begin\{|\\end\{/, hint: "Use Typst functions like 'matrix(a,b;c,d)' not \\begin{matrix}...\\end{matrix}" },
    { pattern: /\\text\{/, hint: "Use quotes for text in math: `\"text\"` not `\\text{text}`" },
    { pattern: /\\displaystyle/, hint: "Typst doesn't need \\displaystyle" },
    { pattern: /\\limits/, hint: "Typst doesn't use \\limits; use 'limits' attribute or subscript/superscript directly" },
    { pattern: /\\left\||\\right\||\\left\.|\\right\./, hint: "Typst doesn't use \\left| or \\right.; use 'lr()' or size keywords" },
    { pattern: /\\label\{/, hint: "Typst doesn't use \\label{}; use labels with the @ syntax or 'label' field" },
    { pattern: /\\ref\{/, hint: "Typst doesn't use \\ref{}; use '@label' references" },
    { pattern: /\\cite\{/, hint: "Typst doesn't use \\cite{}; use bibliography entries" },
    { pattern: /\\newline/, hint: "Typst uses linebreak() or just a newline, not \\newline" },
    { pattern: /\\hspace\{/, hint: "Typst uses 'h' spacing function, not \\hspace{}" },
    { pattern: /\\vspace\{/, hint: "Typst uses 'v' spacing function, not \\vspace{}" },
    { pattern: /\\quad|\\qquad/, hint: "Typst uses 'quad' or 'quad(2)' not \\quad or \\qquad" },
    { pattern: /\\tag\{/, hint: "Typst doesn't use \\tag{} for equation numbers" },
    { pattern: /\\nonumber/, hint: "Typst doesn't use \\nonumber" },
  ]

  for (const { pattern, hint } of latexPatterns) {
    if (pattern.test(equation)) {
      throw new Error(`SYSTEM ERROR: Math block "${blockLabel}" contains LaTeX syntax. ${hint}. Rewrite the equation using Typst math syntax only.`)
    }
  }

  const eq = equation.replace(/"[^"]*"/g, "")

  const typstValidFunctions = new Set([
    "abs", "acos", "asin", "atan", "atan2", "ceil", "cos", "cbrt", "cosh",
    "deg", "diff", "dot", "floor", "frac", "gamma", "gcd", "hypot", "inf",
    "integral", "lcm", "lr", "max", "min", "mod", "norm", "prod", "quo",
    "rem", "round", "sin", "sinh", "sqrt", "sum", "tan", "tanh", "trunc",
    "alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta",
    "iota", "kappa", "lambda", "mu", "nu", "xi", "omicron", "pi", "rho",
    "sigma", "tau", "upsilon", "phi", "chi", "psi", "omega",
    "Alpha", "Beta", "Gamma", "Delta", "Epsilon", "Zeta", "Eta", "Theta",
    "Iota", "Kappa", "Lambda", "Mu", "Nu", "Xi", "Omicron", "Pi", "Rho",
    "Sigma", "Tau", "Upsilon", "Phi", "Chi", "Psi", "Omega",
    "arrow", "Rightarrow", "Leftarrow", "rightarrow", "leftarrow", "mapsto",
    "implies", "iff", "to", "bi", "mat", "vec", "matrix", "cases",
  ])

  const backslashCommands = eq.match(/\\([a-zA-Z]+)/g)
  if (backslashCommands) {
    for (const cmd of backslashCommands) {
      const name = cmd.slice(1)
      if (!typstValidFunctions.has(name)) {
        throw new Error(`SYSTEM ERROR: Math block "${blockLabel}" contains '${cmd}' which looks like LaTeX. Typst math uses function names WITHOUT backslashes. If '${name}' is a valid Typst function, write it as '${name}' without the backslash. Otherwise, check the Typst math docs for the correct syntax. Rewrite the entire equation in Typst format.`)
      }
    }
  }
}

function validateBlocksForEscapedNewlines(name: string, rawArgs: Record<string, unknown> | null | undefined) {
  if (name === "addBlock" || name === "insertBlock") {
    validateNoEscapedNewlines([rawArgs])
  } else if (name === "updateBlock") {
    validateNoEscapedNewlines([{ type: "code", data: rawArgs?.data }])
  } else if (name === "setBlocks") {
    const blocks = rawArgs?.blocks as any[] | undefined
    if (blocks) validateNoEscapedNewlines(blocks)
  }
}

// ─── Data Normalization ────────────────────────────────────────────────

function normalizeBlockData(type: string, data?: Record<string, unknown>): Record<string, unknown> {
  const norm = { ...(data ?? {}) }
  const validFields = BLOCK_DATA_FIELDS[type]

  if (type === "heading") {
    if (!norm.text) {
      const t = norm.heading || norm.title || norm.subheading || norm.subject || norm.name || norm.header || norm.content
      if (t) norm.text = String(t)
    }
    delete norm.title; delete norm.subheading; delete norm.subject; delete norm.header; delete norm.heading; delete norm.content
    if (norm.level !== undefined) {
      const parsedLevel = parseInt(String(norm.level), 10)
      norm.level = !isNaN(parsedLevel) && parsedLevel >= 1 && parsedLevel <= 6 ? parsedLevel : 1
    }
  } else if (type === "paragraph") {
    if (!norm.content) {
      const c = norm.text || norm.body || norm.description || norm.markdown || norm.details || norm.value
      if (c) norm.content = String(c)
    }
    delete norm.text; delete norm.body; delete norm.description; delete norm.markdown; delete norm.details; delete norm.value
    if (norm.alignment) {
      norm.alignment = "left"
    }
  } else if (type === "section") {
    if (!norm.heading) {
      const h = norm.title || norm.subheading || norm.subject || norm.name || norm.header
      if (h) norm.heading = String(h)
    }
    delete norm.title; delete norm.subheading; delete norm.subject; delete norm.header

    if (!norm.content) {
      const c = norm.text || norm.body || norm.description || norm.markdown || norm.details || norm.value
      if (c) norm.content = String(c)
    }
    delete norm.text; delete norm.body; delete norm.description; delete norm.markdown; delete norm.details; delete norm.value

    if (norm.level !== undefined) {
      const parsedLevel = parseInt(String(norm.level), 10)
      norm.level = !isNaN(parsedLevel) && parsedLevel >= 1 && parsedLevel <= 6 ? parsedLevel : 1
    }
    if (norm.alignment) {
      norm.alignment = "left"
    }
  } else if (type === "code") {
    if (!norm.code) {
      const c = norm.text || norm.content || norm.source || norm.snippet || norm.value
      if (c) norm.code = String(c)
    }
    delete norm.text; delete norm.content; delete norm.source; delete norm.snippet
    if (!norm.language && norm.lang) {
      norm.language = String(norm.lang); delete norm.lang
    }
  } else if (type === "math") {
    if (!norm.equation) {
      const eq = norm.formula || norm.latex || norm.typst || norm.math || norm.code || norm.expression || norm.content
      if (eq) norm.equation = String(eq)
    }
    delete norm.formula; delete norm.latex; delete norm.typst; delete norm.math; delete norm.code; delete norm.expression; delete norm.content
  } else if (type === "problem") {
    if (!norm.question) {
      const q = norm.problem || norm.title || norm.heading || norm.prompt || norm.statement || norm.task
      if (q) norm.question = String(q)
    }
    delete norm.title; delete norm.heading; delete norm.prompt; delete norm.statement; delete norm.task
    if (!norm.solution) {
      const s = norm.answer || norm.explanation || norm.content || norm.result || norm.code
      if (s) norm.solution = String(s)
    }
    delete norm.answer; delete norm.explanation; delete norm.content; delete norm.result
  } else if (type === "callout") {
    if (!norm.content) {
      const c = norm.text || norm.message || norm.body
      if (c) norm.content = String(c)
    }
    delete norm.text; delete norm.message; delete norm.body
  } else if (type === "blockquote") {
    if (!norm.quote) {
      const q = norm.content || norm.text || norm.body
      if (q) norm.quote = String(q)
    }
    if (!norm.citation) {
      const c = norm.author || norm.source
      if (c) norm.citation = String(c)
    }
    delete norm.text; delete norm.body; delete norm.author; delete norm.source
  } else if (type === "definition") {
    if (!norm.term) {
      const t = norm.title || norm.name || norm.word || norm.concept
      if (t) norm.term = String(t)
    }
    if (!norm.definition) {
      const d = norm.content || norm.text || norm.meaning || norm.description
      if (d) norm.definition = String(d)
    }
    delete norm.title; delete norm.name; delete norm.word; delete norm.concept
    delete norm.text; delete norm.meaning
  } else if (type === "appendix") {
    if (!norm.title) {
      const t = norm.heading || norm.name
      if (t) norm.title = String(t)
    }
    if (!norm.content) {
      const c = norm.text || norm.body
      if (c) norm.content = String(c)
    }
    delete norm.heading; delete norm.text; delete norm.body
  } else if (type === "toc") {
    if (!norm.title) {
      const t = norm.heading || norm.name
      if (t) norm.title = String(t)
    }
  } else if (type === "contact") {
    if (!norm.name) {
      const n = norm.fullName || norm.person || norm.displayName || norm.author
      if (n) norm.name = String(n)
    }
    delete norm.fullName; delete norm.person; delete norm.displayName
  } else if (type === "experience") {
    if (!norm.company) {
      const c = norm.organization || norm.employer || norm.workplace || norm.org || norm.companyName
      if (c) norm.company = String(c)
    }
    delete norm.organization; delete norm.employer; delete norm.workplace; delete norm.org; delete norm.companyName
    if (!norm.role) {
      const r = norm.position || norm.title || norm.jobTitle || norm.job
      if (r) norm.role = String(r)
    }
    delete norm.position; delete norm.jobTitle; delete norm.job
    if (norm.description && !norm.bullets?.length) {
      const desc = String(norm.description)
      const lines = desc.split("\n").filter(Boolean)
      if (lines.length > 1) norm.bullets = lines
    }
  } else if (type === "education") {
    if (!norm.school) {
      const s = norm.institution || norm.university || norm.college || norm.schoolName
      if (s) norm.school = String(s)
    }
    delete norm.institution; delete norm.university; delete norm.college; delete norm.schoolName
    if (!norm.degree) {
      const d = norm.major || norm.qualification || norm.program || norm.deg
      if (d) norm.degree = String(d)
    }
    delete norm.major; delete norm.qualification; delete norm.program; delete norm.deg
  } else if (type === "project") {
    if (!norm.name) {
      const n = norm.projectName || norm.title || norm.app || norm.repo
      if (n) norm.name = String(n)
    }
    delete norm.projectName; delete norm.app; delete norm.repo
    if (norm.description && !norm.bullets?.length) {
      const desc = String(norm.description)
      const lines = desc.split("\n").filter(Boolean)
      if (lines.length > 1) norm.bullets = lines
    }
  } else if (type === "footnote") {
    if (!norm.content && norm.text) norm.content = String(norm.text)
    delete norm.text
  } else if (type === "mermaid") {
    if (!norm.source) {
      const s = norm.code || norm.definition || norm.diagram || norm.text || norm.content
      if (s) norm.source = String(s)
    }
    delete norm.code; delete norm.definition; delete norm.diagram; delete norm.text; delete norm.content
    if (norm.theme !== undefined) {
      const validThemes = ["default", "neutral", "forest", "dark"]
      if (!validThemes.includes(String(norm.theme))) delete norm.theme
    }
  } else if (type === "ref") {
    if (!norm.target && norm.id) norm.target = String(norm.id)
    delete norm.id
  } else if (type === "bibliography") {
    if (!norm.title && norm.heading) norm.title = String(norm.heading)
    delete norm.heading
  }

  if (validFields) {
    for (const k of Object.keys(norm)) {
      if (!validFields.has(k)) delete norm[k]
    }
  }
  return norm
}

function sanitizeBlockDataFields(type: string, data: Record<string, unknown>): Record<string, unknown> {
  const validFields = BLOCK_DATA_FIELDS[type]
  if (!validFields) return data
  const result: Record<string, unknown> = {}
  for (const k of validFields) {
    if (k in data) {
      result[k] = data[k]
    }
  }
  return result
}

// ─── Tool Executor ─────────────────────────────────────────────────────

export interface ToolCallRequest {
  id: string
  name: string
  args: Record<string, unknown>
}

export interface ToolResult {
  toolName: string
  success: boolean
  error?: string
  state?: {
    blocks?: unknown[]
    title?: string
    pdfOptions?: Record<string, unknown>
  }
}

export function executeTool(
  name: string,
  rawArgs: Record<string, unknown> | null | undefined,
  session: Session,
  initialBlocks: string,
): ToolResult {
  const args = rawArgs || {}

  try {
    validateBlocksForEscapedNewlines(name, rawArgs)
  } catch (e: any) {
    return { toolName: name, success: false, error: e.message }
  }

  try {
    switch (name) {
      case "setBlocks": {
        let rawBlocks = args.blocks as Array<Record<string, unknown>> | undefined
        // Legacy sessions (pre-coverPage) may include cover blocks in a
        // wholesale rewrite. Hoist the first one into pdfOptions.coverPage
        // and drop all of them instead of erroring.
        const legacyCovers = (rawBlocks ?? []).filter((b) => b?.type === "cover") as Array<Record<string, unknown>>
        if (legacyCovers.length > 0) {
          rawBlocks = rawBlocks!.filter((b) => b?.type !== "cover")
          const first = legacyCovers.find((b) => !b.disabled) ?? legacyCovers[0]
          executeTool("setCover", { enabled: !first.disabled, ...(first.data as Record<string, unknown> | undefined) }, session, initialBlocks)
          args.blocks = rawBlocks
        }
        // Deep structural validation
        if (rawBlocks) {
          const structuralErr = validateStructuralConstraints(rawBlocks)
          if (structuralErr) return { toolName: name, success: false, error: structuralErr }
        }
        const processedBlocks = (rawBlocks ?? []).map((b, i) => {
          const data = normalizeBlockData((b.type as string) || "", (b.data as Record<string, unknown>) || {})
          if ((b.type as string) === "math" && typeof data.equation === "string") {
            validateMathEquation(data.equation, (b.name as string) || "untitled")
          }
          // Deep content validation per block
          const contentErr = validateBlockContentDeep((b.type as string) || "", data, (b.name as string) || undefined, i)
          if (contentErr) throw new Error(contentErr)
          return { ...b, data }
        })

        const existingImages = (session.blocks ?? []).filter((b: any) => b?.type === "image")
        if (existingImages.length > 0) {
          const unassignedImages = [...existingImages]
          for (const b of processedBlocks) {
            if (b.type !== "image") continue
            const bId = typeof b.id === "string" ? b.id.trim() : ""
            const bName = typeof b.name === "string" ? b.name.trim() : ""
            let matchIdx = bId ? unassignedImages.findIndex((img: any) => img.id === bId) : -1
            if (matchIdx === -1) {
              const cleanName = (n: string) => n.toLowerCase().replace(/\.[a-z0-9]+$/i, "").replace(/[^a-z0-9]/g, "")
              const bClean = bName ? cleanName(bName) : ""
              matchIdx = unassignedImages.findIndex((img: any) => {
                const imgClean = typeof img.name === "string" ? cleanName(img.name) : ""
                if (!bClean || !imgClean) return false
                if (bClean === imgClean) return true
                // Score-based matching: prefer exact matches, then substring, then token-match
                const bTokens = bClean.split(/(\d+)/).filter(Boolean)
                const imgTokens = imgClean.split(/(\d+)/).filter(Boolean)
                const commonTokens = bTokens.filter(t => imgTokens.includes(t))
                if (commonTokens.length >= Math.min(bTokens.length, imgTokens.length) * 0.5) return true
                if (bClean.length >= 4 && imgClean.length >= 4 && (bClean.includes(imgClean) || imgClean.includes(bClean))) return true
                return false
              })
              // Single-image fallback: if only one unassigned image remains and the new block
              // has at least some name, match it
              if (matchIdx === -1 && unassignedImages.length === 1 && bClean.length >= 2) matchIdx = 0
            }
            if (matchIdx !== -1) {
              const matchedImg = unassignedImages[matchIdx] as any
              b.id = matchedImg.id
              if (!b.name && matchedImg.name) b.name = matchedImg.name
              b.data = { ...(matchedImg.data as Record<string, unknown>), ...(b.data as Record<string, unknown>) }
              unassignedImages.splice(matchIdx, 1)
            }
          }
          const lastUserMsg = [...session.messages].reverse().find((m) => m.role === "user" && (typeof m.content !== "string" || !m.content.startsWith("SYSTEM")))?.content
          const userText = typeof lastUserMsg === "string" ? lastUserMsg.toLowerCase() : ""
          const isExplicitRemove = !/\b(don'?t|do not|never|avoid|keep|save|preserve)\b/.test(userText) && /\b(remove|delete|drop|clear|wipe|erase|trash)\s+(the\s+)?(image|photo|picture|figure|illustration|graphic|file)s?\b/.test(userText)
          if (unassignedImages.length > 0 && !isExplicitRemove) {
            for (const img of unassignedImages) {
              processedBlocks.push({ ...(img as any), data: { ...(img as any).data } })
            }
          }
        }

        const existingCodeMath = (session.blocks ?? []).filter((b: any) =>
          (b?.type === "code" && typeof b?.data?.code === "string" && b.data.code.trim().length > 20) ||
          (b?.type === "math" && typeof b?.data?.equation === "string" && b.data.equation.trim().length > 5)
        )
        for (const existing of existingCodeMath) {
          const eId = (existing as any).id
          const existingData = (existing as any).data
          const newBlock = processedBlocks.find((b: any) => b.id === eId)
          if (newBlock) {
            const newData = newBlock.data || {}
            if (existing.type === "code" && typeof existingData.code === "string" && existingData.code.trim().length > 20) {
              const newCode = typeof newData.code === "string" ? newData.code.trim() : ""
              if (newCode.length < 10 || newCode !== existingData.code.trim().slice(0, newCode.length)) {
                const snippet = existingData.code.length > 80 ? existingData.code.slice(0, 80) + "..." : existingData.code
                return { toolName: name, success: false, error: "SYSTEM ERROR: setBlocks would overwrite existing code block '" + eId + "' with different content. Current code: \"" + snippet + "\". Call readBlock('" + eId + "') first to inspect." }
              }
            }
            if (existing.type === "math" && typeof existingData.equation === "string" && existingData.equation.trim().length > 5) {
              const newEq = typeof newData.equation === "string" ? newData.equation.trim() : ""
              if (newEq !== existingData.equation.trim()) {
                return { toolName: name, success: false, error: "SYSTEM ERROR: setBlocks would overwrite existing math block '" + eId + "'. Use updateBlock to modify equations." }
              }
            }
          }
        }

        if (rawBlocks) {
          const ids = processedBlocks.map(b => b.id as string).filter(Boolean)
          if (new Set(ids).size !== ids.length) {
            return { toolName: name, success: false, error: "Duplicate block IDs detected in setBlocks." }
          }
        }

        session.blocks = processedBlocks.map((b) => {
          const rawData = b.data as Record<string, unknown> | undefined
          const data = rawData && Object.keys(rawData).length > 0
            ? { ...getDefaultData(b.type as string), ...rawData }
            : getDefaultData(b.type as string)
          const id = (typeof b.id === "string" && b.id.trim()) ? b.id : crypto.randomUUID()
          return { ...b, data, id }
        })
        return { toolName: name, success: true, state: { blocks: session.blocks } }
      }

      case "addBlock": {
        // Legacy sessions (pre-coverPage) may replay addBlock(type:"cover").
        // Convert to the setCover equivalent instead of erroring.
        if (args.type === "cover") {
          const legacy = executeTool("setCover", { enabled: !args.disabled, ...(args.data as Record<string, unknown> | undefined) }, session, initialBlocks)
          return { ...legacy, toolName: name }
        }
        const id = crypto.randomUUID()
        const rawData = normalizeBlockData(args.type as string, args.data as Record<string, unknown> | undefined)
        if (args.type === "math" && typeof rawData.equation === "string") {
          validateMathEquation(rawData.equation, args.name as string || "untitled")
        }
        const contentErr = validateBlockContentDeep(args.type as string, rawData, args.name as string | undefined)
        if (contentErr) return { toolName: name, success: false, error: contentErr }
        const data = Object.keys(rawData).length > 0
          ? { ...getDefaultData(args.type as string), ...rawData }
          : getDefaultData(args.type as string)
        session.blocks = [
          ...session.blocks,
          { id, type: args.type, data, ...(args.name ? { name: args.name as string } : {}), ...(args.disabled ? { disabled: true } : {}) },
        ]
        return { toolName: name, success: true, state: { blocks: session.blocks } }
      }

      case "insertBlock": {
        const id = crypto.randomUUID()
        const rawData = normalizeBlockData(args.type as string, args.data as Record<string, unknown> | undefined)
        if (args.type === "math" && typeof rawData.equation === "string") {
          validateMathEquation(rawData.equation, args.name as string || "untitled")
        }
        const contentErr = validateBlockContentDeep(args.type as string, rawData, args.name as string | undefined)
        if (contentErr) return { toolName: name, success: false, error: contentErr }
        const data = Object.keys(rawData).length > 0
          ? { ...getDefaultData(args.type as string), ...rawData }
          : getDefaultData(args.type as string)
        const newBlock = { id, type: args.type, data, ...(args.name ? { name: args.name as string } : {}), ...(args.disabled ? { disabled: true } : {}) }

        const targetBlockId = args.targetBlockId ? String(args.targetBlockId).trim() : null
        const position = args.position === "before" ? "before" : "after"

        if (targetBlockId) {
          const targetIdx = session.blocks.findIndex((b) => (b as Record<string, unknown>).id === targetBlockId)
          if (targetIdx !== -1) {
            const insertIdx = position === "before" ? targetIdx : targetIdx + 1
            const updated = [...session.blocks]
            updated.splice(insertIdx, 0, newBlock)
            session.blocks = updated
            return { toolName: name, success: true, state: { blocks: session.blocks } }
          }
          const availableIds = session.blocks.map((b) => "'" + (b as Record<string, unknown>).id + "'").join(", ")
          return { toolName: name, success: false, error: "insertBlock failed: targetBlockId '" + targetBlockId + "' not found! Available IDs: " + availableIds + "." }
        }

        session.blocks = [...session.blocks, newBlock]
        return { toolName: name, success: true, state: { blocks: session.blocks } }
      }

      case "patchBlockContent": {
        const blockId = String(args.blockId).replace(/,+$/, "").trim()
        const index = session.blocks.findIndex((b) => (b as Record<string, unknown>).id === blockId)
        if (index === -1) {
          const availableIds = session.blocks.map((b) => "'" + (b as Record<string, unknown>).id + "'").join(", ")
          return { toolName: name, success: false, error: "Block with id '" + blockId + "' not found! Available IDs: " + availableIds + "." }
        }
        const block = session.blocks[index] as Record<string, unknown>
        const data = { ...((block.data as Record<string, unknown>) || {}) }
        const targetText = String(args.targetText ?? "")
        const replacementText = String(args.replacementText ?? "")
        const field = args.field ? String(args.field) : undefined

        const textFieldCandidates = field
          ? [field]
          : ["content", "code", "equation", "question", "solution", "quote", "definition", "heading"]

        let targetField: string | null = null
        for (const f of textFieldCandidates) {
          if (typeof data[f] === "string" && (data[f] as string).includes(targetText)) {
            targetField = f
            break
          }
        }

        if (!targetField) {
          const existingField = textFieldCandidates.find(f => typeof data[f] === "string")
          const currentVal = existingField ? String(data[existingField]) : ""
          const previewVal = currentVal.length > 120 ? currentVal.slice(0, 120) + "..." : currentVal
          return { toolName: name, success: false, error: "patchBlockContent failed: targetText '" + targetText + "' not found in block '" + blockId + "'. Current content: \"" + previewVal + "\"" }
        }

        const idx = (data[targetField] as string).indexOf(targetText)
        data[targetField] = (data[targetField] as string).slice(0, idx) + replacementText + (data[targetField] as string).slice(idx + targetText.length)
        session.blocks[index] = { ...block, data }
        return { toolName: name, success: true, state: { blocks: session.blocks } }
      }

      case "updateBlock": {
        const blockId = String(args.blockId).replace(/,+$/, "").trim()
        if (!blockId || blockId === "undefined" || blockId === "null") {
          const availableIds = session.blocks.map((b) => "'" + (b as Record<string, unknown>).id + "'").join(", ")
          return { toolName: name, success: false, error: "updateBlock requires valid blockId. Available IDs: " + availableIds + "." }
        }
        const index = session.blocks.findIndex((b) => (b as Record<string, unknown>).id === blockId)
        if (index === -1) {
          const availableIds = session.blocks.map((b) => "'" + (b as Record<string, unknown>).id + "'").join(", ")
          return { toolName: name, success: false, error: "Block '" + blockId + "' not found! Available IDs: " + availableIds + "." }
        }
        const block = session.blocks[index] as Record<string, unknown>
        const blockType = block.type as string
        const rawData = normalizeBlockData(blockType, args.data as Record<string, unknown> | undefined)
        if (blockType === "math" && typeof rawData.equation === "string") {
          validateMathEquation(rawData.equation, (block.name as string) || "untitled")
        }
        const contentErr = validateBlockContentDeep(blockType, rawData, (block.name as string) || undefined)
        if (contentErr) return { toolName: name, success: false, error: contentErr }

        const existingData = { ...(block.data as Record<string, unknown>) }
        const inputData = (args.data as Record<string, unknown>) || {}
        const aliasKeys = ["title", "subheading", "subject", "header", "text", "body", "description",
          "markdown", "details", "value", "source", "snippet", "formula", "latex", "typst", "math",
          "expression", "content", "problem", "prompt", "statement", "task", "answer", "explanation",
          "result", "message", "author", "word", "concept", "meaning", "heading", "name", "fullName",
          "person", "displayName", "organization", "employer", "workplace", "org", "companyName",
          "position", "jobTitle", "job", "institution", "university", "college", "schoolName",
          "major", "qualification", "program", "deg", "projectName", "app", "repo"]
        for (const alias of aliasKeys) {
          if (alias in inputData) delete existingData[alias]
        }

        const merged = { ...existingData, ...rawData }
        const cleanData = sanitizeBlockDataFields(blockType, merged)

        session.blocks[index] = {
          ...block,
          ...(args.name !== undefined ? { name: args.name as string } : {}),
          ...(args.disabled !== undefined ? { disabled: args.disabled as boolean } : {}),
          data: cleanData,
        }
        return { toolName: name, success: true, state: { blocks: session.blocks } }
      }

      case "removeBlock": {
        const blockId = String(args.blockId ?? "").replace(/,+$/, "").trim()
        if (!blockId || blockId === "undefined" || blockId === "null") {
          const availableIds = session.blocks.map((b) => "'" + (b as Record<string, unknown>).id + "'").join(", ")
          return { toolName: name, success: false, error: "removeBlock requires valid blockId. Available IDs: " + availableIds + "." }
        }
        const index = session.blocks.findIndex((b) => (b as Record<string, unknown>).id === blockId)
        if (index === -1) {
          const availableIds = session.blocks.map((b) => "'" + (b as Record<string, unknown>).id + "'").join(", ")
          return { toolName: name, success: false, error: "Block '" + blockId + "' not found! Available IDs: " + availableIds + "." }
        }
        session.blocks = session.blocks.filter((b) => (b as Record<string, unknown>).id !== blockId)
        return { toolName: name, success: true, state: { blocks: session.blocks } }
      }

      case "reorderBlocks": {
        const ids = args.blockIds as string[] | undefined
        if (!ids) return { toolName: name, success: true, state: { blocks: session.blocks } }
        const allIds = new Set(session.blocks.map((b) => (b as Record<string, unknown>).id as string))
        const providedIds = new Set(ids)
        for (const id of allIds) {
          if (!providedIds.has(id)) {
            return { toolName: name, success: false, error: "Block '" + id + "' missing from reorderBlocks. You must provide ALL block IDs." }
          }
        }
        if (ids.length !== allIds.size) {
          return { toolName: name, success: false, error: "reorderBlocks received " + ids.length + " IDs but there are " + allIds.size + " blocks." }
        }
        const orderMap: Record<string, number> = {}
        ids.forEach((id, i) => { orderMap[id] = i })
        session.blocks = [...session.blocks].sort((a, b) =>
          orderMap[(a as Record<string, unknown>).id as string] - orderMap[(b as Record<string, unknown>).id as string]
        )
        return { toolName: name, success: true, state: { blocks: session.blocks } }
      }

      case "setTitle": {
        const newTitle = String(args.title ?? "").trim()
        if (!newTitle) return { toolName: name, success: false, error: "setTitle requires a non-empty title string." }
        const genericPattern = /^(document|assignment|report|lab report|research paper|thesis|resume|untitled|my document|paper|essay|project|note|article|draft)$/i
        if (genericPattern.test(newTitle)) {
          return { toolName: name, success: false, error: "SYSTEM ERROR: Title '" + newTitle + "' is too generic. Use a specific title." }
        }
        session.title = newTitle
        return { toolName: name, success: true, state: { title: session.title } }
      }

      case "setPdfOption": {
        const parsedOptions: Record<string, unknown> = {}
        if (args.options && typeof args.options === "object") {
          for (const [k, v] of Object.entries(args.options)) {
            let parsed: unknown = v
            if (typeof v === "string") {
              if (v === "true") parsed = true
              else if (v === "false") parsed = false
              else if (!isNaN(Number(v)) && v.trim() !== "") parsed = Number(v)
            }
            parsedOptions[k] = parsed
          }
        }
        if (args.key && args.value !== undefined) {
          let parsed: unknown = args.value
          if (typeof args.value === "string") {
            if (args.value === "true") parsed = true
            else if (args.value === "false") parsed = false
            else if (!isNaN(Number(args.value)) && args.value.trim() !== "") parsed = Number(args.value)
          }
          parsedOptions[args.key as string] = parsed
        }
        if (Object.keys(parsedOptions).length === 0) {
          return { toolName: name, success: false, error: "setPdfOption requires either key+value or options object." }
        }
        session.pdfOptions = { ...session.pdfOptions, ...parsedOptions }
        return { toolName: name, success: true, state: { pdfOptions: session.pdfOptions } }
      }

      case "setCover": {
        const current = (session.pdfOptions.coverPage as Record<string, unknown> | undefined) ?? {
          enabled: false,
          title: "",
          author: "",
          subject: "",
          date: "",
          college: "",
          registrationNumber: "",
          lines: [],
        }

        const updates = args ?? {}
        const lines = updates.lines as Array<{ label?: unknown; value?: unknown }> | undefined
        if (lines !== undefined) {
          if (!Array.isArray(lines)) {
            return { toolName: name, success: false, error: "setCover lines must be an array of {label, value} objects." }
          }
          if (lines.length > 20) {
            return { toolName: name, success: false, error: `setCover supports at most 20 custom lines, got ${lines.length}.` }
          }
        }
        if (updates.variant !== undefined && !["centered", "minimal", "academic"].includes(String(updates.variant))) {
          return { toolName: name, success: false, error: 'setCover variant must be "centered", "minimal", or "academic".' }
        }
        if (updates.enabled === undefined) updates.enabled = true

        const next: Record<string, unknown> = { ...current }
        for (const key of ["enabled", "title", "author", "subject", "date", "college", "registrationNumber", "lines", "variant"] as const) {
          if (updates[key] !== undefined) next[key] = updates[key]
        }
        // An enabled cover with no content renders as a near-blank page —
        // require at least a title so the model always commits something.
        if (next.enabled && !String(next.title ?? "").trim() && updates.title === undefined) {
          return { toolName: name, success: false, error: "setCover requires a non-empty title when enabling the cover page." }
        }

        session.pdfOptions = { ...session.pdfOptions, coverPage: next }
        return { toolName: name, success: true, state: { pdfOptions: session.pdfOptions } }
      }

      case "selectTemplate": {
        const templateId = args?.templateId
        if (!templateId || !TEMPLATES[templateId]) {
          return { toolName: name, success: false, error: "Missing/invalid templateId. Available: " + Object.keys(TEMPLATES).join(", ") }
        }
        const template = TEMPLATES[templateId]
        const hasContentBlocks = (session.blocks ?? []).some((b: any) =>
          b?.type && b.type !== "pagebreak" && b.type !== "hr" && b.data &&
          Object.values(b.data).some((v: any) => typeof v === "string" && v.trim().length > 0)
        )
        if (hasContentBlocks) {
          return { toolName: name, success: false, error: "SYSTEM ERROR: Cannot call selectTemplate on a document with existing content." }
        }
        const newBlocks = template.blockPresets.map((preset: any) => ({
          id: crypto.randomUUID(),
          type: preset.type,
          data: { ...getDefaultData(preset.type), ...preset.data },
        }))
        session.blocks = newBlocks
        if (template.pdfOptions) {
          session.pdfOptions = { ...session.pdfOptions, ...template.pdfOptions }
        }
        return { toolName: name, success: true, state: { blocks: session.blocks, title: session.title, pdfOptions: session.pdfOptions } }
      }

      case "compileDocument": {
        session.status = "waiting"
        return { toolName: name, success: true, state: { blocks: session.blocks, title: session.title, pdfOptions: session.pdfOptions } }
      }

      case "showChanges": {
        let initial: any[] = []
        try { initial = JSON.parse(initialBlocks || "[]") } catch { initial = [] }
        const current = session.blocks
        const oldMap = new Map(initial.map((b: any) => [b.id, b]))
        const newMap = new Map(current.map((b: any) => [b.id, b]))
        const lines: string[] = []

        for (const [id, block] of oldMap) {
          if (!newMap.has(id)) {
            lines.push("- Removed: " + (block.type || "unknown") + " block '" + (block.id || id) + "'")
          }
        }

        for (const [id, block] of newMap) {
          if (!oldMap.has(id)) {
            lines.push("+ Added: " + (block.type || "unknown") + " block '" + (block.id || id) + "'")
          }
        }

        for (const [id, block] of newMap) {
          const old = oldMap.get(id)
          if (old) {
            const oldData = JSON.stringify(old.data || {})
            const newData = JSON.stringify(block.data || {})
            if (oldData !== newData) {
              lines.push("~ Modified: " + (block.type || "unknown") + " block '" + (block.id || id) + "'")
            }
          }
        }

        const oldOrder = initial.filter((b: any) => newMap.has(b.id)).map((b: any) => b.id)
        const newOrder = current.filter((b: any) => oldMap.has(b.id)).map((b: any) => b.id)
        if (oldOrder.join(",") !== newOrder.join(",")) {
          lines.push("↻ Reordered: blocks changed position")
        }

        const summary = lines.length > 0 ? lines.join("\n") : "(no changes made yet)"
        return { toolName: name, success: true, state: { diff: summary } }
      }

      case "readBlocks": {
        let blocks = [...session.blocks]
        const ids = args.ids as string[] | undefined
        const type = args.type as string | undefined
        const search = args.search as string | undefined
        if (ids && ids.length > 0) blocks = blocks.filter((b) => ids.includes((b as Record<string, unknown>).id as string))
        if (type) blocks = blocks.filter((b) => (b as Record<string, unknown>).type === type)
        if (search) {
          const q = search.toLowerCase()
          blocks = blocks.filter((b) => {
            const bAny = b as Record<string, unknown>
            if (typeof bAny.name === "string" && bAny.name.toLowerCase().includes(q)) return true
            const data = bAny.data as Record<string, unknown> | undefined
            if (data) {
              for (const val of Object.values(data)) {
                if (typeof val === "string" && val.toLowerCase().includes(q)) return true
              }
            }
            return false
          })
        }
        const result = blocks.map((b: any) => {
          if (!b || typeof b !== "object") return b
          const { data, ...rest } = b
          if (!data) return b
          const { preview, file, ...restData } = data
          // Add staleness hint for image descriptions
          const resultBlock = { ...rest, data: restData }
          if (b.type === "image" && restData.descriptionTimestamp) {
            const ageMs = Date.now() - (Number(restData.descriptionTimestamp) || 0)
            if (ageMs > 3600_000) {
              resultBlock.data = { ...restData, _hint: "description and ocrText may be stale (over 1 hour old). Consider re-uploading the image for fresh AI analysis." }
            } else {
              resultBlock.data = restData
            }
          } else if (b.type === "image" && !restData.descriptionTimestamp) {
            resultBlock.data = { ...restData, _hint: "image description timestamp unknown. description and ocrText may not reflect current image content." }
          } else {
            resultBlock.data = restData
          }
          return resultBlock
        })
        return { toolName: name, success: true, state: { blocks: result } }
      }

      case "readBlock": {
        const id = String(args.id ?? "")
        const block = session.blocks.find((b) => (b as Record<string, unknown>).id === id)
        if (!block) {
          const availableIds = session.blocks.map((b) => "'" + (b as Record<string, unknown>).id + "'").join(", ")
          return { toolName: name, success: false, error: "Block '" + id + "' not found. Available IDs: " + availableIds + "." }
        }
        const bAny = block as any
        const { data, ...rest } = bAny
        if (!data) return { toolName: name, success: true, state: { block: { ...rest, data: {} } } }
        const { preview, file, ...restData } = data
        return { toolName: name, success: true, state: { block: { ...rest, data: restData } } }
      }

      case "askUser": {
        session.status = "waiting"
        if (!args.questionId) args.questionId = crypto.randomUUID()
        return { toolName: name, success: true, state: { questionId: args.questionId as string, status: "waiting" } }
      }

      case "complete": {
        const lastUserMsg = [...session.messages].reverse()
          .find((m) => m.role === "user" && (typeof m.content !== "string" || !m.content.startsWith("SYSTEM")))?.content
        const userText = typeof lastUserMsg === "string" ? lastUserMsg.trim() : ""

        const isGreetingOrQuery = (text: string): boolean => {
          const t = text.trim().toLowerCase()
          if (!t) return true
          const greetings = ["hi", "hello", "hey", "yo", "good morning", "good afternoon", "good evening", "howdy", "what's up", "sup", "help"]
          if (greetings.includes(t) || greetings.some((g) => t.startsWith(g + " ") || t.startsWith(g + "!") || t.startsWith(g + "."))) return true
          const affirmations = ["thanks", "thank you", "looks good", "ok", "okay", "perfect", "great", "awesome", "sure", "yes", "no", "nice", "done", "got it", "all set", "that's it", "that's all", "that's everything", "i'm done", "finished", "all done", "no more changes", "looks great", "looks perfect", "good to go", "ready to go"]
          if (affirmations.some((a) => t.includes(a))) return true
          if (t.endsWith("?") || t.startsWith("what") || t.startsWith("why") || t.startsWith("how") || t.startsWith("can you") || t.startsWith("is ")) return true
          return false
        }

        // Check if ANY document-editing tool was called in THIS turn only
        const docEditedInTurn = (args._docEditedInTurn as boolean) || false
        const turnStartIndex = (args._turnStartIndex as number) ?? 0
        const currentTurnMessages = session.messages.slice(turnStartIndex)
        const anyEditInHistory = currentTurnMessages.some(m => {
          if (m.role !== "assistant" || !Array.isArray(m.content)) return false
          return m.content.some((p: any) =>
            p?.type === "tool-call" && ["addBlock", "insertBlock", "updateBlock", "patchBlockContent", "removeBlock", "setBlocks", "reorderBlocks"].includes(p.toolName)
          )
        })

        if (!docEditedInTurn && !anyEditInHistory && userText && !isGreetingOrQuery(userText)) {
          return { toolName: name, success: false, error: "SYSTEM ERROR: You called 'complete' without executing any document editing tools. User requested: \"" + userText + "\". First use readBlock/readBlocks to inspect the current document, then use editing tools." }
        }

        let parsedInitial: any[] = []
        try { parsedInitial = JSON.parse(initialBlocks) } catch { parsedInitial = [] }
        const initialImages: { id: string; name?: string }[] = parsedInitial.filter((b: any) => b?.type === "image")
        const currentImageIds = new Set((session.blocks ?? []).filter((b: any) => b?.type === "image").map((b: any) => b.id))
        const missingImages = initialImages.filter((img) => !currentImageIds.has(img.id))
        if (missingImages.length > 0) {
          const lastMsg = [...session.messages].reverse().find((m) => m.role === "user" && (typeof m.content !== "string" || !m.content.startsWith("SYSTEM")))?.content
          const ut = typeof lastMsg === "string" ? lastMsg.toLowerCase() : ""
          const hasRemoveIntent = /\b(remove|delete|wipe|erase|nuke|discard|trash)\b/i.test(ut) && (
            /\b(image|picture|photo|screenshot|diagram|figure|illustration|graphic|drawing)\b/i.test(ut) ||
            /\b(all|every|each|those|these)\b.{0,30}\b(remove|delete|wipe|erase|nuke|discard|trash)\b/i.test(ut) ||
            /\b(remove|delete|wipe|erase|nuke|discard|trash)\b.{0,30}\b(all|every|each|everything)\b/i.test(ut)
          )
          if (!hasRemoveIntent) {
            return { toolName: name, success: false, error: "SYSTEM ERROR: Existing image block(s) missing. Use askUser to ask the user whether to remove them." }
          }
        }

        session.status = "complete"
        return { toolName: name, success: true, state: { blocks: session.blocks, title: session.title, pdfOptions: session.pdfOptions } }
      }

      default:
        return { toolName: name, success: false, error: "Unknown tool: " + name }
    }
  } catch (e: any) {
    return { toolName: name, success: false, error: e.message || String(e) }
  }
}
