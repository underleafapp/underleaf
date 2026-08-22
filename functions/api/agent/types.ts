export interface Env {
  AGENT_SESSIONS: KVNamespace
  DB: D1Database
  DATA_BUCKET?: R2Bucket
  GEMINI_API_KEY?: string
  GEMINI_API_KEYS?: string
  OPENAI_API_KEY?: string
  OPENAI_API_KEYS?: string
  DEEPSEEK_API_KEY?: string
  DEEPSEEK_API_KEYS?: string
  // Model configuration — can be overridden via env vars
  OPENAI_MODEL_CHEAP?: string   // default: "gpt-5.4-nano"
  OPENAI_MODEL_DEFAULT?: string  // default: "gpt-5.4-mini"
  GEMINI_MODEL_DEFAULT?: string  // default: "gemini-3.5-flash-lite"
  DEEPSEEK_MODEL_DEFAULT?: string // default: "deepseek-v4-flash"
  OPENAI_MODELS?: string         // comma-separated list of available OpenAI models
  GEMINI_MODELS?: string         // comma-separated list of available Gemini models
  DEEPSEEK_MODELS?: string       // comma-separated list of available DeepSeek models
}

export type AgentMode = "plan" | "build"

export const DEFAULT_MODELS = {
  openaiCheap: "gpt-5.4-nano",
  openaiDefault: "gpt-5.4-mini",
  geminiDefault: "gemini-3.5-flash-lite",
  deepseekDefault: "deepseek-v4-flash",
}

export const PREMIUM_AGENT_MODEL = "gpt-5.6-luna"

export const OPENAI_MODELS_LIST = [
  "gpt-5.4-mini", "gpt-5.4-nano", "gpt-5.4", "gpt-5.6-sol",
  "gpt-5.6-terra", "gpt-5.6-luna", "o3", "o3-mini", "o4-mini",
]

export const GEMINI_MODELS_LIST = [
  "gemini-3.6-flash", "gemini-3.5-flash-lite",
]

export const DEEPSEEK_MODELS_LIST = [
  "deepseek-v4-flash",
]

export const DEEPSEEK_BASE_URL = "https://api.deepseek.com"

export interface SessionMessagePart {
  type: string
  text?: string
  toolName?: string
  args?: Record<string, unknown>
  result?: unknown
  input?: Record<string, unknown>
  output?: Record<string, unknown>
  toolCallId?: string
  url?: string
  contentType?: string
  filename?: string
  data?: string
}

export interface Session {
  id: string
  draftId?: string
  messages: Array<{
    role: "user" | "assistant" | "tool"
    content: string | SessionMessagePart[]
  }>
  blocks: unknown[]
  blocksVersion: number
  title: string
  pdfOptions: Record<string, unknown>
  blockDefaults?: Record<string, Record<string, unknown>>
  status: "active" | "waiting" | "complete"
  updatedAt: number
  compilationFixCount?: number
  turnIndex?: number
  lessons?: string[]
  agentContinuationToken?: string | null
  agentContinuationReason?: "step_limit" | "timeout" | null
  agentContinuationCount?: number
  agentContinuationExpiresAt?: number | null
  agentContinuationClaimId?: string | null
  agentContinuationClaimedUntil?: number | null
}

export function computeBlocksVersion(blocks: unknown[]): number {
  let hash = 0
  for (const b of (blocks || [])) {
    if (!b || typeof b !== "object") continue
    const id = (b as Record<string, unknown>).id
    const type = (b as Record<string, unknown>).type
    if (typeof id === "string") {
      for (let i = 0; i < id.length; i++) {
        hash = ((hash << 5) - hash) + id.charCodeAt(i)
        hash = hash & hash
      }
    }
    if (typeof type === "string") {
      for (let i = 0; i < type.length; i++) {
        hash = ((hash << 5) - hash) + type.charCodeAt(i)
        hash = hash & hash
      }
    }
  }
  return Math.abs(hash)
}

export type TaskComplexity = "simple" | "complex" | "approval"

export type Provider = "openai" | "gemini" | "deepseek"

export interface StreamChunk {
  type: "text" | "tool_call" | "finish" | "reasoning"
  content?: string
  toolCallId?: string
  toolName?: string
  args?: string
  finishReason?: string
  usage?: { promptTokens: number; completionTokens: number }
}

export const BLOCK_TYPES = [
  "heading", "paragraph", "section", "code", "image", "problem", "table", "toc",
  "appendix", "hr", "pagebreak", "math", "barchart", "mermaid", "drawing", "callout",
  "blockquote", "definition", "contact", "experience", "education",
  "project", "shape", "list", "footnote", "ref", "bibliography",
] as const

export const BLOCK_DATA_FIELDS: Record<string, Set<string>> = {
  heading: new Set(["text", "level", "variant", "accentColor", "label", "fontFamily"]),
  paragraph: new Set(["content", "alignment", "fontFamily"]),
  section: new Set(["heading", "content", "variant", "alignment", "level", "columns", "label", "backgroundColor", "accentColor"]),
  code: new Set(["language", "code", "variant", "backgroundColor"]),
  image: new Set(["caption", "width", "alignment", "borderRadius", "file", "preview", "description", "ocrText", "label", "borderColor", "borderWidth", "descriptionTimestamp"]),
  problem: new Set(["number", "question", "solution", "variant"]),
  table: new Set(["caption", "headers", "rows", "showHeader", "variant"]),
  toc: new Set(["title"]),
  appendix: new Set(["title", "content"]),
  hr: new Set(["variant"]),
  pagebreak: new Set([]),
  math: new Set(["equation", "isBlock", "caption", "label"]),
  barchart: new Set(["title", "labels", "datasets", "caption", "alignment", "colors", "barBorderRadius", "showValues"]),
  mermaid: new Set(["source", "theme", "caption", "alignment", "width", "label"]),
  drawing: new Set(["strokes", "caption", "alignment", "width", "label"]),
  callout: new Set(["content", "variant"]),
  blockquote: new Set(["quote", "citation", "variant", "accentColor"]),
  definition: new Set(["term", "definition", "variant", "cardBackground"]),
  contact: new Set(["name", "title", "email", "phone", "location", "links", "layout"]),
  experience: new Set(["company", "location", "role", "startDate", "endDate", "isCurrent", "description", "bullets", "technologies"]),
  education: new Set(["school", "degree", "field", "startDate", "endDate", "gpa", "honors", "relevantCoursework"]),
  project: new Set(["name", "role", "url", "description", "technologies", "bullets", "startDate", "endDate"]),
  shape: new Set(["shapeType", "width", "height", "fill", "stroke", "strokeWidth"]),
  list: new Set(["ordered", "items", "start"]),
  footnote: new Set(["content", "label"]),
  ref: new Set(["target", "supplement"]),
  bibliography: new Set(["title", "entries"]),
}

export const TEMPLATES: Record<string, {
  name: string
  description: string
  blockPresets: Array<{ type: string; data: Record<string, unknown> }>
  pdfOptions?: Record<string, unknown>
}> = {
  "lab-report": {
    name: "Lab Report",
    description: "Standard lab report with cover, objective, methodology, code, and results",
    blockPresets: [
      { type: "section", data: { heading: "Objective", content: "" } },
      { type: "section", data: { heading: "Methodology", content: "" } },
      { type: "code", data: { language: "python", code: "" } },
      { type: "section", data: { heading: "Results", content: "" } },
    ],
    pdfOptions: {
      coverPage: { enabled: true, title: "", author: "", subject: "", date: "", college: "", registrationNumber: "", lines: [], variant: "academic" },
    },
  },
  "research-paper": {
    name: "Research Paper",
    description: "Academic paper with cover, table of contents, introduction, methodology, results, and conclusion",
    blockPresets: [
      { type: "toc", data: { title: "Table of Contents" } },
      { type: "section", data: { heading: "Introduction", content: "" } },
      { type: "section", data: { heading: "Methodology", content: "" } },
      { type: "section", data: { heading: "Results", content: "" } },
      { type: "section", data: { heading: "Conclusion", content: "" } },
    ],
    pdfOptions: {
      coverPage: { enabled: true, title: "", author: "", subject: "", date: "", college: "", registrationNumber: "", lines: [], variant: "centered" },
    },
  },
  "resume": {
    name: "Resume",
    description: "Professional resume with contact header, education, experience, and projects",
    blockPresets: [
      { type: "contact", data: { name: "", title: "", email: "", phone: "", location: "", links: [{ label: "LinkedIn", url: "" }, { label: "GitHub", url: "" }], layout: "horizontal" } },
      { type: "education", data: { school: "", degree: "", field: "", startDate: "", endDate: "", gpa: "", honors: "", relevantCoursework: "" } },
      { type: "experience", data: { company: "", location: "", role: "", startDate: "", endDate: "", isCurrent: false, description: "", bullets: [""], technologies: [] } },
      { type: "project", data: { name: "", role: "", url: "", description: "", technologies: [], bullets: [""], startDate: "", endDate: "" } },
    ],
  },
  "thesis-chapter": {
    name: "Thesis Chapter",
    description: "Academic thesis chapter with formal cover, table of contents, introduction, literature review, methodology, results, and conclusion",
    blockPresets: [
      { type: "toc", data: { title: "Table of Contents" } },
      { type: "section", data: { heading: "Introduction", content: "" } },
      { type: "section", data: { heading: "Literature Review", content: "" } },
      { type: "section", data: { heading: "Methodology", content: "" } },
      { type: "section", data: { heading: "Results", content: "" } },
      { type: "section", data: { heading: "Conclusion", content: "" } },
    ],
    pdfOptions: {
      coverPage: { enabled: true, title: "", author: "", subject: "", date: "", college: "", registrationNumber: "", lines: [{ label: "Supervisor", value: "" }], variant: "academic" },
    },
  },
  "custom": {
    name: "Custom / Freeform",
    description: "Blank document with no predefined structure — you define the blocks from scratch",
    blockPresets: [],
  },
}
