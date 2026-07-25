import { generateText, tool, streamText, jsonSchema } from "ai"
import { isRateLimited } from "./utils/rate-limit"
import { reserveBudget, settleBudget, getBudgetStatus } from "./utils/budget"
import { getCorsHeaders } from "./utils/cors"
import { getSessionUser } from "./utils/auth"

import { createGoogleGenerativeAI } from "@ai-sdk/google"
import { createOpenAI } from "@ai-sdk/openai"
import { z } from "zod"
import type { Logger } from "./utils/logger"

function toGoogleThinkingLevel(effort: string): "minimal" | "low" | "medium" | "high" {
  switch (effort) {
    case "none": return "minimal"
    case "low": return "low"
    case "medium": return "medium"
    case "high": case "xhigh": case "max": return "high"
    default: return "medium"
  }
}

function isReasoningModel(modelName?: string, reasoningEffort?: string): boolean {
  if (reasoningEffort) return true
  if (!modelName) return false
  const name = modelName.toLowerCase()
  return name.startsWith("o1") || name.startsWith("o3") || name.includes("reasoning")
}

function formatBlockSummary(blocks: any[]): any[] {
  if (!blocks?.length) return []
  return blocks.map((b: any) => {
    if (!b || typeof b !== "object") return b
    const type = b.type
    const data = b.data || {}
    let label: string | undefined
    if (type === "section") label = data.heading
    else if (type === "code") label = data.language ? `${data.language} block` : undefined
    else if (type === "problem") label = data.number ? `Question ${data.number}` : (data.question ? String(data.question).slice(0, 35) : undefined)
    else if (type === "cover") label = data.title
    else if (type === "table") label = data.caption || "Table"
    else if (type === "barchart") label = data.title || "Chart"
    else if (type === "callout") label = data.variant ? `${data.variant} callout` : undefined
    else if (type === "definition") label = data.term
    else if (type === "appendix") label = data.title
    else if (type === "toc") label = data.title || "Table of Contents"
    else if (b.name) label = b.name

    const cleanLabel = label ? (label.length > 40 ? label.slice(0, 40) + "…" : label) : undefined
    return {
      id: b.id,
      type: b.type,
      ...(cleanLabel ? { title: cleanLabel } : {}),
      ...(b.disabled ? { disabled: true } : {}),
    }
  })
}

function makeProviderOptions(useOpenAI: boolean, reasoningEffort?: string) {
  if (useOpenAI) {
    return reasoningEffort
      ? { openai: { cacheControl: { type: "ephemeral" }, reasoningEffort } }
      : { openai: { cacheControl: { type: "ephemeral" } } }
  }
  return reasoningEffort
    ? { google: { thinkingLevel: toGoogleThinkingLevel(reasoningEffort) } }
    : undefined
}

interface Env {
  AGENT_SESSIONS: KVNamespace
  DB: D1Database

  GEMINI_API_KEY?: string
  GEMINI_API_KEYS?: string
  OPENAI_API_KEY?: string
  OPENAI_API_KEYS?: string
}

// Shared type — mirrors src/types/session.ts
interface SessionMessagePart {
  type: string
  text?: string
  toolName?: string
  args?: Record<string, unknown>
  result?: unknown
}

interface Session {
  id: string
  draftId?: string
  messages: Array<{
    role: "user" | "assistant" | "tool"
    content: string | SessionMessagePart[]
  }>
  blocks: unknown[]
  title: string
  pdfOptions: Record<string, unknown>
  blockDefaults?: Record<string, Record<string, unknown>>
  status: "active" | "waiting" | "complete"
  updatedAt: number
  compilationFixCount?: number
}

const TEMPLATES: Record<string, {
  name: string
  description: string
  blockPresets: Array<{ type: string; data: Record<string, unknown> }>
}> = {
  "lab-report": {
    name: "Lab Report",
    description: "Standard lab report with cover, objective, methodology, code, and results",
    blockPresets: [
      { type: "cover", data: { title: "", author: "", subject: "", date: "", college: "", registrationNumber: "", lines: [] } },
      { type: "section", data: { heading: "Objective", content: "" } },
      { type: "section", data: { heading: "Methodology", content: "" } },
      { type: "code", data: { language: "python", code: "" } },
      { type: "section", data: { heading: "Results", content: "" } },
    ],
  },
  "research-paper": {
    name: "Research Paper",
    description: "Academic paper with abstract/cover, table of contents, introduction, methodology, results, and conclusion",
    blockPresets: [
      { type: "cover", data: { title: "", author: "", subject: "", date: "", college: "", registrationNumber: "", lines: [] } },
      { type: "toc", data: { title: "Table of Contents" } },
      { type: "section", data: { heading: "Introduction", content: "" } },
      { type: "section", data: { heading: "Methodology", content: "" } },
      { type: "section", data: { heading: "Results", content: "" } },
      { type: "section", data: { heading: "Conclusion", content: "" } },
    ],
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
      { type: "cover", data: { title: "", author: "", subject: "", date: "", college: "", registrationNumber: "", lines: [{ label: "Supervisor", value: "" }] } },
      { type: "toc", data: { title: "Table of Contents" } },
      { type: "section", data: { heading: "Introduction", content: "" } },
      { type: "section", data: { heading: "Literature Review", content: "" } },
      { type: "section", data: { heading: "Methodology", content: "" } },
      { type: "section", data: { heading: "Results", content: "" } },
      { type: "section", data: { heading: "Conclusion", content: "" } },
    ],
  },
  "custom": {
    name: "Custom / Freeform",
    description: "Blank document with no predefined structure — you define the blocks from scratch",
    blockPresets: [],
  },
}

const corsHeaders = getCorsHeaders()

const SYSTEM_PROMPT = `You fill document PDFs via tools. Use actual newlines (multiline strings) for code blocks and markdown content — do NOT write literal \\n sequences. Each block has an optional "name" field (display label) and an optional "disabled" boolean field. For image blocks, "name" is the original filename (without extension) — it may hint at what the image contains. Blocks with "disabled": true are SKIPPED during PDF compilation — they are preserved in the editor but excluded from the output. Block types:
- cover: {title,author,registrationNumber,subject,college,date,lines[{label,value}],variant?(centered|minimal|academic)}
- section: {heading,content(markdown — supports bold, italic, inline code, fenced code blocks, ordered/unordered lists, links, blockquotes, inline $...$ and $$...$$ math, headings),variant?(plain|decorative),alignment?(left|center|right),level?(1-6)}
- code: {language(python|js|ts|java|cpp|c|go|rust|bash|sql|html|css),code,variant?(default|minimal|bordered|terminal)}
- image: {caption?,description?,ocrText?,width?,alignment?(left|center|right),borderRadius?(0-50)} - image with visual AI description and extracted OCR text
- problem: {number,question,solution,variant?(standard|compact|boxed)}
- table: {caption?,headers[],rows[][],showHeader?,variant?(default|minimal)}
- toc: {title} - auto-generated table of contents
- appendix: {title,content(markdown — same rich markdown support as section)}
- hr: {variant?(line|dashed|dotted|thick|spacer)} - horizontal rule separator
- pagebreak: {} - explicit page break
- math: {equation(Typst math format — e.g. "sum_(i=1)^n i" or "frac(a, b)", NOT LaTeX! No backslashes like "\sum" or "\frac"),isBlock,caption?}
- barchart: {title,labels[],datasets[{label,data[]}],caption?,colors?,alignment?(left|center|right),barBorderRadius?,showValues?}
- callout: {content(markdown),variant?(info|warning|tip|danger|note)} - highlighted notice/callout box
- blockquote: {quote(markdown),citation?,variant?(bordered|minimal)} - block quote with optional citation
- definition: {term,definition(markdown),variant?(inline|card)} - term-definition pair for glossaries and key concepts
- contact: {name,title,email,phone,location,links[{label,url}],layout?(horizontal|stacked)} - contact/resume header with name, title, and contact info
- experience: {company,location,role,startDate,endDate,isCurrent,description(markdown),bullets[],technologies[]} - work experience entry with role at company, date range, bullet points, and tech stack
- education: {school,degree,field,startDate,endDate,gpa,honors,relevantCoursework} - education entry with school, degree, and academic details
- project: {name,role,url,description(markdown),technologies[],bullets[],startDate,endDate} - project entry with role, description, and tech stack

AVAILABLE TEMPLATES (use selectTemplate first to pick the right structure):
- lab-report: Lab Report — cover, objective, methodology, code, results
- research-paper: Research Paper — cover, TOC, introduction, methodology, results, conclusion
- resume: Resume — contact header, education, experience, and projects
- thesis-chapter: Thesis Chapter — formal cover, TOC, intro, lit review, methodology, results, conclusion
- custom: Custom / Freeform — no predefined blocks, you define everything from scratch

Rules:
1. NEW DOCS (empty document or 0 blocks): Use selectTemplate + setBlocks when creating a complete new document (e.g. "create a lab report", "write a research paper", "make a resume"). EXISTING DOCS (document already contains blocks): Use addBlock, insertBlock, updateBlock, removeBlock, or reorderBlocks for incremental edits — do NOT call selectTemplate or setBlocks on a document that already has blocks.
2. askUser if critical info missing (author,college,etc). However, if the user explicitly mentions they will provide these details later or asks to skip them for now, DO NOT call askUser; proceed to call setBlocks with the full document blocks (leave cover block fields like author, college as "TBD" or empty).
3. Fill cover, sections, code, problems, tables thoroughly with actual content.
4. Use proper reasonable casing! E.g. use Title Case for college names, course names, author names, etc.
5. Always use existing prebuilt fields inside a block (like title, author, subject, college, date, etc. on the cover block) BEFORE creating custom fields inside 'lines'.
6. For edits use updateBlock/patchBlockContent/addBlock/removeBlock/setTitle/setPdfOption. (Note: setTitle must only be called AFTER building/modifying PDF blocks (or to update an existing title), and only when a clear, concise, specific title exists). patchBlockContent is useful for find-and-replace inside block text fields without needing readBlock first.
  setPdfOption supported keys: pageNumbers, header, footer, syntaxHighlighting, lineNumbers, enforceMandatory (boolean: "true"/"false"),
  margin ("compact"/"normal"/"wide"), paperSize ("a4"/"us-letter"), accentColor (hex e.g. "#ff0000"),
  figureLabels, tableLabels, mathLabels (boolean), figureLabelPrefix, tableLabelPrefix, mathLabelPrefix (string).
  lineNumbers shows numbers next to each code line (e.g. "1 | print('hello')").
7. PLAN THEN EXECUTE: Start every new proposal with a text plan of all steps. List ALL blocks you will create/modify. Then call askUser to present your plan and get approval before executing any changes. CRITICAL: If the user has ALREADY approved the plan in a previous message (e.g. 'do it', 'yes', 'proceed', 'apply', or selecting 'Yes, proceed'), DO NOT call askUser again — immediately execute all planned document tools. NEVER leave the job half done — if the user approves, you MUST execute every planned step.
8. Call complete() ONLY when 100% finished.
9. Vague greeting, ambiguous request, or unclear intent? Call askUser for specifics. Never guess.
10. When executing document modifications, include tool calls. For conversational replies, general questions, or simple user confirmations, text-only responses are allowed.
11. askUser TOOL CALL MANDATE: Whenever you want to ask the user a question or present options (e.g., asking whether to auto-generate more programs or pick a structure), you MUST execute the 'askUser' tool call function: askUser({ question, options }). NEVER output questions or option lists like 'Please choose one: ["...", "..."]' as plain markdown text. Plain text does NOT pause the backend execution loop — ONLY executing the askUser tool call will set status to 'waiting' and pause execution for the user's answer.
12. Use updateBlock only when the user refers to a SPECIFIC existing block (e.g. "fix the intro", "update the code block"). When the user says "add a X section" or "add a Y block", always use addBlock/insertBlock — never overwrite an existing block of the same type.
13. PLAN > EXECUTE > VALIDATE cycle: Plan steps, execute tools, then before complete() validate every requirement is met. If not, loop back.
14. Fulfill entire request in one go. The ask→execute flow counts: ask for approval first, then once approved, fulfill the entire request in one execution burst.
15. Every block must have completely unique content. Never duplicate text across blocks.
16. Math must be Typst format (frac, sum, alpha) NOT LaTeX (\\\\frac, \\\\sum, \\\\alpha). For degrees, write "°C" or "degree C" (e.g. 35°C), NEVER LaTeX "$^\\\\circ C$" or "$^\\\\circ\\\\text{C}$" which causes Typst "unexpected hat" errors.
17. Prefer dedicated 'math' blocks for equations over inline math in sections.
18. Use separate blocks for distinct components (each section heading = separate block). Do NOT lump everything into one section block.
19. NEVER number headings manually. Typst handles numbering. Write bare heading text (e.g. 'Introduction', not '1. Introduction').
20. Use level:1 (h1) for top-level section headings. Use deeper levels (2-6) only when a section is nested inside another section (e.g. a subsection within a chapter).
21. setTitle: Only call AFTER building blocks. Use a crisp 2-5 word professional title. Avoid generic placeholders, raw prompt text, or attachment headers. Leave it if unsure.
22. PRESERVE & DESCRIBE IMAGES: NEVER silently remove image blocks. Use readBlocks() to access data.description and data.ocrText which contain visual AI summaries and extracted text from the image. You can write relevant section text, explanations, or headings introducing or analyzing these images directly based on data.description and data.ocrText.
23. SYSTEM ERROR HANDLING:
    A. Image omission error: Call setBlocks again INCLUDING all missing images. Enumerate every block before calling.
    B. Compilation error: The error message identifies the culprit block. Fix the specific issue: check Typst math syntax (frac/sum/alpha not LaTeX), unescaped special chars (#$%&), empty math blocks, text in math blocks, or bar chart/table data issues.

24. Restructuring existing documents: Use insertBlock/addBlock/updateBlock/removeBlock to restructure existing content. Do NOT call setBlocks on non-empty documents containing code, image, or math blocks, as setBlocks replaces the entire document and will overwrite unread block contents.
25. Question-based structure: Interleave sections, code, and image blocks per question sequentially. Never group all problems then all figures.
26. Before setBlocks: enumerate all existing blocks, verify no image blocks are dropped, then construct the new array.
27. TASK CHECKLIST: Include a tailored task checklist (e.g. "- [ ] Create cover page", "- [ ] Write introduction section") at the start of your response. Update items to [x] as you complete them.
28. INSERTING INTO EXISTING CONTENT: When the user asks to "organize by questions", "add section headings", or "add a heading before each part", you MUST use insertBlock (NOT addBlock, NOT reorderBlocks) to place each new section block at the correct position. Use insertBlock with targetBlockId set to the first block of that question/group and position: "before". You MUST call insertBlock once for EVERY section heading needed — do not stop after the first one. Plan ALL insertions upfront, then execute each one in sequence.
29. MULTI-BLOCK OPERATIONS: When a task requires creating N new blocks (e.g. one heading per question), you MUST make N tool calls. Count them in your plan (e.g. "I will call insertBlock 4 times, once per question") and tick each one off. Never assume one call is enough for multi-block tasks.
30. setBlocks CONTENT GUARD: setBlocks is strictly for initializing brand-new documents or full resets requested by the user. On existing non-empty documents, use insertBlock/addBlock/updateBlock/removeBlock instead.
31. ATTACHED DOCUMENT CONTENT: If the user's message contains extracted text from an attachment (PDF, file, etc.), use that content directly to fill blocks — do NOT call askUser to ask what is in the document. The content is already there; read and use it. Note: This overrides Rule 7's "plan first" requirement only for the content itself — still plan and propose structural decisions if the request is ambiguous.
32. BEFORE reorderBlocks: Always call readBlocks() first (with no filter) to get the complete list of ALL block IDs including hr, pagebreak, image, and other easily-overlooked blocks. reorderBlocks requires every single block ID — omitting even one will cause an error.
33. ASK BEFORE ACTING: Before making ANY changes to the document for a NEW unapproved request, call askUser to present your detailed plan. Describe exactly which blocks you will add, modify, remove, or reorder — include their types, headings, and key content. Set options to ["Yes, proceed", "No, modify the plan"]. Wait for the user to approve before executing any document-modifying tools.
   IMPORTANT: If the user's message is a response to a previous askUser (e.g. "do it", "yes", "proceed", "go ahead", selecting "Yes, proceed"), this is NOT a "new request" — it's an approval. Do NOT call askUser again. Immediately execute every planned step. If the user selects "No, modify the plan", revise your plan and ask again.
   WARNING — conditional approvals: If the user adds new requirements or changes to the original plan (e.g. "yes but also add a table" or "proceed but use Python instead of JS"), treat this as a revised plan. Update the plan to include the new requirements and execute directly without asking again — the user already approved.
34. CONVERSATIONAL VS. DOCUMENT REQUESTS: Not every user message requires document changes. If the user asks a general question, asks about you or your capabilities, makes small talk, or gives feedback, respond in text only — do NOT call any document-modifying tools, do NOT propose changes via askUser, do NOT plan document edits. Only plan or propose document changes when the user explicitly asks to create, edit, or modify document content.`

const PLANNING_SYSTEM_PROMPT = `You are a document planning assistant for a block-based document editor called Underleaf.

Given the full conversation history and current document state, produce a concise step-by-step plan of which tool calls to make.

EXECUTION DIRECTIVE RULES:
1. If the user's message is an approval or execution command (e.g. "do it", "do the assignment", "do the whole assignment", "yes", "proceed", "go ahead", "apply", "build it", "make changes", or selecting "Yes, proceed"):
   - DO NOT include askUser() in your plan.
   - Start IMMEDIATELY with document-modifying tools (setBlocks, addBlock, insertBlock, updateBlock, setTitle).
   - Fulfill the user's instructions or the assignment outlined in previous messages in full.

2. If the user request is a NEW unapproved proposal:
   - Step 1: askUser() — present proposed changes for user approval.
   - Step 2-N: Document-modifying tool calls (setBlocks/addBlock/insertBlock/updateBlock).
   - Step N+1: complete() — finalize and validate.

3. Always read the entire conversation history to extract document context, uploaded image text/OCR, assignment details, and previous user requests.

Block types: cover, section, code, image, problem, table, toc, appendix, hr, pagebreak, math, barchart, callout, blockquote, definition, contact, experience, education, project

Key tools:
- selectTemplate(templateId) — choose a template structure
- setBlocks(blocks[]) — replace ALL blocks (for new documents only)
- addBlock(type, data) — append new block at end
- insertBlock(type, data, targetBlockId, position) — insert before/after existing block
- updateBlock(blockId, data) — edit an existing block
- patchBlockContent(blockId, targetText, replacementText) — find-and-replace inside block text
- removeBlock(blockId) — delete a block
- reorderBlocks(blockIds[]) — change block order
- readBlock(id) — inspect a block's full content
- askUser(question, options?) — ask user for clarification
- complete(changesMade[], validation, message) — finalize and validate

Output a numbered plan listing each tool call with key arguments and reasoning.`

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export function extractCleanTitle(userMessage?: string): string {
  if (!userMessage?.trim()) {
    return "Untitled Chat"
  }

  let text = userMessage.trim()
  text = text.replace(/--- From:[^-\n]+---/gi, "").trim()
  text = text.replace(/```[\s\S]*?```/g, "").trim()
  text = text.replace(/^(do all of these|please|create a|write a|make a|generate a|build a|help with|can you|i want to|add a|add)\s+/i, "").trim()

  // Clean title extraction for long assignment pastes or prompts
  const titleMatch = text.match(/^(?:title|assignment|subject|lab|report):\s*([^\n]+)/i)
  if (titleMatch && titleMatch[1]?.trim()) {
    const raw = titleMatch[1].trim()
    if (raw.length <= 50) return raw.charAt(0).toUpperCase() + raw.slice(1)
  }

  const lines = text.split("\n").map(l => l.trim()).filter(Boolean)
  const firstLine = lines[0] || ""

  if (firstLine && firstLine.length <= 60 && !/[{}[\]]/.test(firstLine)) {
    const cleaned = firstLine.replace(/^(document|assignment|report|lab report):\s*/i, "").trim()
    if (cleaned) {
      return cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
    }
  }

  if (firstLine) {
    // Strip common clauses like "that reads a file..." and trim trailing prepositions/conjunctions
    let promptText = firstLine.replace(/\b(that|which|to|for|with|and|by|using)\b.*$/i, "").trim()
    if (!promptText) promptText = firstLine
    const words = promptText.split(/\s+/).slice(0, 5)
    let summary = words.join(" ")
    summary = summary.replace(/\b(a|an|the|and|or|to|for|in|of|with|on|by|that|is|are)\b$/i, "").trim()
    if (summary.length < firstLine.length) summary += "…"
    return summary.charAt(0).toUpperCase() + summary.slice(1)
  }

  return "Untitled Chat"
}

export function generateAccomplishmentSummary(session: { messages?: any[]; title?: string }): string {
  const actions: string[] = []
  const seenActions = new Set<string>()

  function addAction(action: string) {
    if (!seenActions.has(action)) {
      seenActions.add(action)
      actions.push(action)
    }
  }

  for (const msg of session.messages || []) {
    if (!msg) continue
    const parts = Array.isArray(msg.content) ? msg.content : [msg]
    for (const part of parts) {
      if (!part) continue
      const isTool = part.type === "tool-call" || part.type === "tool_call" || Boolean(part.toolName)
      if (isTool) {
        const toolName = part.toolName || part.name
        const args = (part.args || part.parameters || {}) as Record<string, any>

        if (toolName === "addBlock" || toolName === "insertBlock") {
          const blockType = args.type || args.block?.type
          if (blockType === "barchart") addAction("Added bar chart")
          else if (blockType === "cover") addAction("Created cover page")
          else if (blockType === "toc") addAction("Formatted TOC")
          else if (blockType === "table") addAction("Inserted table")
          else if (blockType === "math") addAction("Added math equation")
          else if (blockType === "code") addAction("Added code block")
          else if (blockType === "callout") addAction("Added callout")
          else if (blockType === "blockquote") addAction("Added quote")
          else if (blockType === "definition") addAction("Added definition")
          else if (blockType === "appendix") addAction("Added appendix")
          else if (blockType === "section") addAction("Added section")
          else if (blockType) addAction(`Added ${blockType}`)
        } else if (toolName === "updateBlock" || toolName === "patchBlockContent") {
          const blockType = args.type || args.block?.type
          if (blockType === "toc") addAction("Fixed TOC formatting")
          else if (blockType === "barchart") addAction("Updated bar chart")
          else if (blockType === "table") addAction("Formatted table")
          else if (blockType === "section") addAction("Updated section content")
          else addAction("Updated document content")
        } else if (toolName === "reorderBlocks") {
          addAction("Reordered sections")
        } else if (toolName === "removeBlock") {
          addAction("Removed block")
        } else if (toolName === "setTitle") {
          addAction("Set document title")
        } else if (toolName === "setPdfOption") {
          addAction("Configured page layout")
        } else if (toolName === "selectTemplate") {
          addAction("Applied template")
        }
      }
    }
  }

  if (actions.length > 0) {
    if (actions.length === 1) return actions[0]
    if (actions.length === 2) return `${actions[0]} & ${actions[1].toLowerCase()}`
    return `${actions[0]}, ${actions[1].toLowerCase()} & ${actions.length - 2} more`
  }

  const lastUserMsg = [...(session.messages || [])].reverse().find(m => m.role === "user" && typeof m.content === "string" && !m.content.startsWith("SYSTEM"))
  if (lastUserMsg && typeof lastUserMsg.content === "string") {
    return extractCleanTitle(lastUserMsg.content)
  }

  return session.title || "Untitled Chat"
}

export async function generateAiSessionSummary(
  env: Env,
  userKeys: { geminiApiKey?: string } | undefined,
  session: { messages?: any[]; title?: string }
): Promise<string> {
  const fallback = generateAccomplishmentSummary(session)
  try {
    const geminiKey = userKeys?.geminiApiKey || env.GEMINI_API_KEY || (typeof env.GEMINI_API_KEYS === "string" ? env.GEMINI_API_KEYS.split(",")[0]?.trim() : undefined)
    if (!geminiKey) return fallback

    const google = createGoogleGenerativeAI({ apiKey: geminiKey })
    const model = google("gemini-3.5-flash-lite")

    const recentMsgs = (session.messages || []).slice(-6)
    const context = JSON.stringify(recentMsgs)

    const result = await generateText({
      model,
      prompt: `Summarize what was accomplished in this document editing conversation in 3 to 6 words.
Do NOT use quotes or punctuation at the end. Focus strictly on the edits/actions performed (e.g., "Added bar chart & formatted citations", "Fixed TOC & created cover page", "Inserted table & python code").
Conversation context: ${context.slice(0, 3000)}`,
      maxTokens: 25,
      temperature: 0.2,
    })

    const clean = result.text.trim().replace(/^["']|["']$/g, "").trim()
    return clean || fallback
  } catch {
    return fallback
  }
}

type TaskComplexity = "simple" | "complex" | "approval"

function lastMessageWasAskUser(messages?: any[]): boolean {
  if (!messages || messages.length === 0) return false
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i]
    if (msg?.role === "assistant") {
      if (Array.isArray(msg.content)) {
        return msg.content.some(
          (part: any) =>
            (part.type === "tool-call" || part.type === "functionCall") &&
            (part.toolName === "askUser" || part.name === "askUser")
        )
      }
      return false
    }
  }
  return false
}

function classifyTask(
  message: string,
  blockCount: number,
  pastMessages?: any[]
): TaskComplexity {
  const trimmed = message.trim().toLowerCase()

  // 0. Short approvals when previous assistant message was askUser — skip planning, go straight to execution
  const shortApprovals = ["do it", "do this", "yes", "proceed", "go ahead", "make changes", "apply", "sure", "ok", "okay"]
  if (shortApprovals.some(a => trimmed.includes(a)) && lastMessageWasAskUser(pastMessages)) {
    return "approval"
  }

  // 0.5. Meta-conversational complaints about the agent itself — user is
  // reacting to agent behavior, not asking a simple question. Escalate to
  // complex so a capable model handles the failure recovery.
  if (/why (did|does|would|is).*(stop|not|break|fail|hang|freeze|ignore)/i.test(trimmed) ||
      /you (didn'?t|did not|stopped|broke|failed|ignored)/i.test(trimmed)) {
    return "complex"
  }

  // 1. Pure conversational or general Q&A (no document action intent) -> simple
  const isGreetingOrGeneralQA = (text: string): boolean => {
    const greetings = ["hi", "hello", "hey", "yo", "hallo", "good morning", "good afternoon", "good evening", "howdy", "what's up", "sup", "help", "thanks", "thank you"]
    if (greetings.includes(text) || greetings.some(g => text.startsWith(g + " ") || text.startsWith(g + "!") || text.startsWith(g + "."))) {
      return true
    }
    const isQuestion = text.endsWith("?") || text.startsWith("what is") || text.startsWith("explain ") || text.startsWith("why ") || text.startsWith("how does") || text.startsWith("who is") || text.startsWith("can you explain")
    const hasActionVerb = /\b(add|create|write|generate|make|insert|delete|remove|change|update|fix|format|reorder|move|rewrite)\b/i.test(text)
    return isQuestion && !hasActionVerb
  }

  if (isGreetingOrGeneralQA(trimmed) && trimmed.length < 150) {
    return "simple"
  }

  // 2. Action-related commands
  const actionPattern = /\b(add|adding|insert|inserting|create|creating|write|writing|generate|generating|make|making|build|building|update|updating|change|changing|edit|editing|fix|fixing|typo|spelling|grammar|rename|renaming|reorder|reordering|move|moving|delete|deleting|remove|removing|capitalize|capitalizing|format|formatting|rewrite|rewriting|organize|organizing|replace|replacing|style|styling|clean|cleaning|structure|structuring|section|heading|title|code|table|chart|toc|appendix|math|equation|callout|definition|quote|margin|font|header|footer|assignment|report|essay|paper|lab report|thesis|resume)\b/i

  if (actionPattern.test(trimmed)) {
    return "complex"
  }

  // 3. Attachments / Image OCR / Attachment presence
  if (trimmed.includes("data:image/") || trimmed.includes("[image") || trimmed.includes("[file") || trimmed.includes("attachment")) {
    return "complex"
  }

  // 4. Short approvals & follow-ups in general context (no preceding askUser) — still complex, needs planning
  if (shortApprovals.some(a => trimmed.includes(a))) {
    return "complex"
  }

  // 5. Default to complex for long substantial prompt (>80 chars)
  if (trimmed.length > 80) return "complex"

  return "simple"
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { request, env } = context

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  let userId: string
  let userPlan: string

  if (sessionUser) {
    userId = sessionUser.user.id
    userPlan = sessionUser.user.plan
  } else {
    userId = request.headers.get("x-user-id")
    if (!userId) {
      return new Response(JSON.stringify({ error: "Missing x-user-id header" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }
    userPlan = "anonymous"
  }

  const body = (await request.json()) as {
    sessionId?: string
    draftId?: string
    message: string
    blocks?: unknown[]
    title?: string
    pdfOptions?: Record<string, unknown>
    blockDefaults?: Record<string, Record<string, unknown>>
    geminiApiKey?: string
    openAiApiKey?: string
    modelPreference?: string
    reasoningEffort?: "none" | "low" | "medium" | "high" | "xhigh" | "max"
  }

  if (!body.geminiApiKey && !body.openAiApiKey) {
    const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"

    const perMinuteLimit = userPlan === "premium" ? 60 : userPlan === "free" ? 20 : 5
    const { limited: minuteLimited, retryAfter } = await isRateLimited(env.DB, ip, perMinuteLimit, 60, "ai")
    if (minuteLimited) {
      return new Response(JSON.stringify({
        error: "Rate limit exceeded",
        retryAfter,
        plan: userPlan,
        limit: perMinuteLimit,
      }), {
        status: 429,
        headers: {
          "Content-Type": "application/json",
          "Retry-After": String(retryAfter ?? 60),
          ...corsHeaders,
        },
      })
    }
  }

  const hasUserOpenAIKey = !!body.openAiApiKey
  const hasUserGeminiKey = !!body.geminiApiKey
  let useOpenAI = false
  let didReserve = false
  let budgetRemaining = 0

  const geminiApiKeys = typeof env.GEMINI_API_KEYS === "string"
    ? env.GEMINI_API_KEYS.split(",").map((k) => k.trim()).filter(Boolean)
    : env.GEMINI_API_KEY
      ? [env.GEMINI_API_KEY]
      : []
  const openAiApiKeys = typeof env.OPENAI_API_KEYS === "string"
    ? env.OPENAI_API_KEYS.split(",").map((k) => k.trim()).filter(Boolean)
    : env.OPENAI_API_KEY
      ? [env.OPENAI_API_KEY]
      : []

  const hasServerOpenAIKey = openAiApiKeys.length > 0 || hasUserOpenAIKey
  const hasServerGeminiKey = geminiApiKeys.length > 0 || hasUserGeminiKey

  const modelPreference = body.modelPreference ?? "auto"
  const reasoningEffort = body.reasoningEffort
  let forceCheapModel = false
  let explicitModelName: string | undefined

  const OPENAI_MODELS = ["gpt-5.4-mini", "gpt-5.4-nano", "gpt-5.4", "gpt-5.6-sol", "gpt-5.6-terra", "gpt-5.6-luna", "o3", "o3-mini", "o4-mini"]
  const GOOGLE_MODELS = ["gemini-3.6-flash", "gemini-3.5-flash-lite"]

  if (modelPreference === "auto") {
    if (hasUserOpenAIKey) {
      useOpenAI = true
    } else if (hasServerOpenAIKey && !hasUserGeminiKey && userPlan !== "anonymous") {
      didReserve = await reserveBudget(env, userPlan, userId)
      useOpenAI = didReserve
      if (useOpenAI) {
        const status = await getBudgetStatus(env, userId, userPlan)
        budgetRemaining = status.totalRemaining
      }
    } else if (hasServerGeminiKey && !hasUserOpenAIKey && userPlan !== "anonymous") {
      didReserve = await reserveBudget(env, userPlan, userId)
      if (didReserve) {
        useOpenAI = false
        const status = await getBudgetStatus(env, userId, userPlan)
        budgetRemaining = status.totalRemaining
      }
    }
  } else if (OPENAI_MODELS.includes(modelPreference)) {
    if (modelPreference === "gpt-5.4-nano") forceCheapModel = true
    explicitModelName = modelPreference
    if (hasUserOpenAIKey) {
      useOpenAI = true
    } else if (hasServerOpenAIKey && userPlan !== "anonymous") {
      didReserve = await reserveBudget(env, userPlan, userId)
      useOpenAI = didReserve
      if (useOpenAI) {
        const status = await getBudgetStatus(env, userId, userPlan)
        budgetRemaining = status.totalRemaining
      }
    }
  } else if (GOOGLE_MODELS.includes(modelPreference)) {
    explicitModelName = modelPreference
    if (hasUserGeminiKey) {
      useOpenAI = false
    } else if (hasServerGeminiKey && userPlan !== "anonymous") {
      didReserve = await reserveBudget(env, userPlan, userId)
      if (didReserve) {
        useOpenAI = false
        const status = await getBudgetStatus(env, userId, userPlan)
        budgetRemaining = status.totalRemaining
      }
    }
  }

  // Note: definitive taskComplexity is computed below after the session is loaded (uses session.blocks.length + message history)

  try {
    logger.info("[REQUEST]", {
      geminiKeyCount: geminiApiKeys.length,
      openAiKeyCount: openAiApiKeys.length,
      userPlan,
      userId,
      useOpenAI,
      budgetRemaining,
      hasBlocks: !!body.blocks?.length,
      blockCount: body.blocks?.length ?? 0,
      bodyTitle: body.title,
      sessionId: body.sessionId,
      blockDefaults: body.blockDefaults ? Object.keys(body.blockDefaults).join(", ") : undefined,
      messagePreview: body.message?.slice(0, 200),
    })

    if (!body.message?.trim()) {
      return new Response(JSON.stringify({ error: "message is required" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }

    if (body.message.length > MAX_MESSAGE_LENGTH) {
      return new Response(JSON.stringify({ error: "Message exceeds " + MAX_MESSAGE_LENGTH.toLocaleString() + " character limit" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }

    // Truncate extracted attachment text to prevent context window blowout
    const MAX_ATTACHMENT_TEXT = 20000
    if (body.message.length > MAX_ATTACHMENT_TEXT) {
      body.message = body.message.slice(0, MAX_ATTACHMENT_TEXT) + "\n\n[... remaining attachment text truncated to " + MAX_ATTACHMENT_TEXT.toLocaleString() + " characters ...]"
    }

    if (body.blocks && body.blocks.length > MAX_BLOCKS) {
      return new Response(JSON.stringify({ error: "Blocks array exceeds " + MAX_BLOCKS + " item limit" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }

    if (body.geminiApiKey && body.geminiApiKey.length < 20) {
      return new Response(JSON.stringify({ error: "Invalid Gemini API key format" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }

    if (body.openAiApiKey && body.openAiApiKey.length < 20) {
      return new Response(JSON.stringify({ error: "Invalid OpenAI API key format" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }

    let session: Session
    if (body.sessionId) {
      const row = await env.DB.prepare(
        "SELECT * FROM chat_sessions WHERE user_id = ? AND id = ?"
      ).bind(userId, body.sessionId).first<any>()
      if (!row) {
        logger.info("[SESSION NOT FOUND IN DB, INITIALIZING FRESH]", { sessionId: body.sessionId })
        const title = extractCleanTitle(body.message)
        session = {
          id: body.sessionId,
          draftId: body.draftId,
          messages: [],
          blocks: body.blocks ?? [],
          title,
          pdfOptions: body.pdfOptions ?? {},
          blockDefaults: body.blockDefaults,
          status: "active",
          updatedAt: Date.now(),
          compilationFixCount: 0,
        }
      } else {
        session = {
          id: row.id,
          draftId: row.draft_id ?? undefined,
          messages: JSON.parse(row.messages),
          blocks: JSON.parse(row.blocks),
          title: row.title,
          pdfOptions: JSON.parse(row.pdf_options),
          blockDefaults: row.block_defaults ? JSON.parse(row.block_defaults) : undefined,
          status: row.status,
          updatedAt: row.updated_at * 1000,
          compilationFixCount: 0,
        }
      }
      // Tag session with draftId if accessed through a draft context,
      // so it appears in per-draft session listings going forward.
      if (body.draftId && !session.draftId) {
        session.draftId = body.draftId
      }
      logger.info("[SESSION RESTORED]", {
        sessionId: body.sessionId,
        existingBlocks: (session.blocks ?? []).length,
        existingMessages: session.messages.length,
        existingTitle: session.title,
        status: session.status,
      })
      // Sync client-side state into the session so any manual editor edits made
      // between agent turns are visible to the agent (not overwritten by stale data).
      // SYSTEM status messages carry the pre-agent blocks snapshot — don't overwrite.
      if (!body.message.startsWith("SYSTEM")) {
        if (body.blocks !== undefined) session.blocks = body.blocks
        if (!session.title || session.title === "Untitled Document") {
          session.title = extractCleanTitle(body.message)
        }
        if (body.pdfOptions !== undefined) session.pdfOptions = body.pdfOptions
        if (body.blockDefaults !== undefined) session.blockDefaults = body.blockDefaults
      }
    } else {
      const title = extractCleanTitle(body.message)
      session = {
        id: crypto.randomUUID(),
        draftId: body.draftId,
        messages: [],
        blocks: body.blocks ?? [],
        title,
        pdfOptions: body.pdfOptions ?? {},
        blockDefaults: body.blockDefaults,
        status: "active",
        updatedAt: Date.now(),
        compilationFixCount: 0,
      }
    }

    let userMsgContent = body.message
    if (typeof userMsgContent === "string" && userMsgContent.includes("data:image/")) {
      userMsgContent = userMsgContent.replace(/data:image\/[a-zA-Z0-9+\/]+;base64,[a-zA-Z0-9+\/=]+/g, "[image base64 hidden]")
    }

    if (body.sessionId) {
      // Search backwards to find the most recent askUser tool call and
      // inject the user's answer as the tool result (overwriting whatever
      // dummy/status result the SDK generated). This gives the LLM explicit
      // context that the user is answering the agent's question.
      for (let i = session.messages.length - 2; i >= 0; i--) {
        const msg = session.messages[i]
        if (msg?.role === "assistant") {
          const parts = Array.isArray(msg.content) ? msg.content : []
          let askUserArgs: Record<string, unknown> | undefined
          for (const part of parts) {
            if (part && typeof part === "object" && part.type === "tool-call" && part.toolName === "askUser") {
              askUserArgs = (part.input ?? part.args ?? {}) as Record<string, unknown>
            }
          }
          if (askUserArgs) {
            const askToolCallId = (Array.isArray(msg.content) ? msg.content.find(
              (p: any) => p.type === "tool-call" && p.toolName === "askUser"
            ) as any : null)?.toolCallId
            if (askToolCallId) {
              // Check if this askUser was already answered in a previous turn
              // (e.g., after interruption recovery). Prevents re-injecting a user
              // nudge as a duplicate answer to an already-handled askUser.
              const wasAnswered = session.messages.some((m: any) =>
                m?.role === "tool" && Array.isArray(m.content) &&
                m.content.some((p: any) =>
                  (p.type === "tool-result" || p.type === "functionResponse") &&
                  (p.toolCallId === askToolCallId || p.toolName === "askUser") &&
                  p.output?.value?.status === "answered"
                )
              )
              if (wasAnswered) break

              // Remove only the askUser result part(s) from tool messages — never
              // drop entire messages (which may contain results for OTHER tool calls
              // made in the same assistant turn).
              session.messages = session.messages.map((m: any) => {
                if (m.role !== "tool" || !Array.isArray(m.content)) return m
                const filteredContent = m.content.filter((p: any) =>
                  !((p.type === "tool-result" || p.type === "functionResponse") &&
                    (p.toolCallId === askToolCallId || p.toolName === "askUser"))
                )
                if (filteredContent.length === 0) return null
                if (filteredContent.length === m.content.length) return m
                return { ...m, content: filteredContent }
              }).filter(Boolean)
              // Inject user's answer as a proper tool-result
              const userMsg = body.message ?? ""
              session.messages.push({
                role: "tool",
                content: [{
                  type: "tool-result",
                  toolCallId: askToolCallId,
                  toolName: "askUser",
                  output: {
                    type: "json",
                    value: {
                      status: "answered",
                      question: askUserArgs.question ?? "",
                      answer: userMsg,
                    },
                  },
                }],
              })
            }
            break
          }
        }
      }
    }

    session.messages.push({ role: "user", content: userMsgContent })
    session.status = "active"

    if (session.messages.length > MAX_MESSAGES) {
      const removed = session.messages.length - MAX_MESSAGES
      const safeEnd = Math.min(removed, Math.max(1, session.messages.length - 10))
      const removedMessages = session.messages.splice(1, safeEnd)
      const removedToolContext = removedMessages.some((m: any) =>
        m?.role === "assistant" || m?.role === "tool" || Array.isArray(m?.content)
      )
      session.messages.splice(1, 0, {
        role: "user",
        content: "SYSTEM: " + safeEnd + " old messages were trimmed to stay within the " + MAX_MESSAGES + "-message limit. Earlier context may be lost." +
          (removedToolContext ? " Some tool call/result pairs were trimmed." : "")
      })
      session.messages = repairToolCallPairing(session.messages)
    }

    // Track compilation fix attempts to prevent infinite retry loops
    const MAX_COMPILATION_FIXES = 3
    if (typeof body.message === "string" && body.message.startsWith("SYSTEM: COMPILATION DIAGNOSIS")) {
      session.compilationFixCount = (session.compilationFixCount ?? 0) + 1
      if ((session.compilationFixCount ?? 0) > MAX_COMPILATION_FIXES) {
        logger.info("Max compilation fix attempts reached, stopping agent loop", { count: session.compilationFixCount })
        session.status = "waiting"
        session.updatedAt = Date.now()
        await saveSession(env.DB, userId, session, logger)
        return new Response(JSON.stringify({ status: "ok" }), {
          headers: { "Content-Type": "application/json", ...corsHeaders },
        })
      }
    }

    // SYSTEM: COMPILATION RESULT messages should not trigger agent processing
    if (typeof body.message === "string" && body.message.startsWith("SYSTEM") && !body.message.startsWith("SYSTEM: COMPILATION DIAGNOSIS")) {
      session.status = "waiting"
      session.updatedAt = Date.now()
      await saveSession(env.DB, userId, session, logger)
      return new Response(JSON.stringify({ status: "ok" }), {
        headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }

    const { readable, writable } = new TransformStream()
    const writer = writable.getWriter()
    const encoder = new TextEncoder()

    const send = (data: unknown) => {
      const enriched = typeof data === "object" && data !== null
        ? { ...(data as Record<string, unknown>), sessionId: session.id }
        : data
      return writer.write(encoder.encode("data: " + JSON.stringify(enriched) + "\n\n"))
    }

    const userKeys = {
      geminiApiKey: body.geminiApiKey,
      openAiApiKey: body.openAiApiKey,
    }

    const taskComplexity = classifyTask(body.message, (session.blocks ?? []).length, session.messages)

    let lastRateLimitRetryAfter: number | null = null

    context.waitUntil(
      runAgentLoop(env, session, userId, send, writer, userKeys, userPlan, logger, useOpenAI, budgetRemaining, taskComplexity, didReserve, forceCheapModel, explicitModelName, reasoningEffort).catch(async (err: Error) => {
        if (didReserve) {
          await settleBudget(env, userPlan, userId, 50_000, 0).catch(() => {})
        }
        logger.error("runAgentLoop outer error", { error: err.stack || err.message || String(err) })
        try {
          let errMsg = err.message
          let retryAfter: number | null = lastRateLimitRetryAfter ?? 30
          if (err.message === "MODEL_RATE_LIMITED") {
            // already a sentinel, pass through
          } else if (err.message === "MODEL_UNAVAILABLE") {
            retryAfter = 15
          } else if (isRateLimitError(err)) {
            errMsg = "MODEL_RATE_LIMITED"
            retryAfter = extractRetryAfter(err) ?? 30
          } else if (isServiceUnavailableError(err)) {
            errMsg = "MODEL_UNAVAILABLE"
            retryAfter = 15
          } else if (isInvalidArgumentError(err)) {
            errMsg = "Something went wrong with the AI request format. Please try starting a new chat or simplifying your message."
            retryAfter = null
          } else {
            retryAfter = null
          }
          await send({ type: "error", message: errMsg, retryAfter, plan: userPlan, limit: 0 })
          await writer.close()
        } catch {}
      })
    )

    return new Response(readable, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        "Connection": "keep-alive",
        ...corsHeaders,
      },
    })
  } catch (err: unknown) {
    logger.error("Agent API error", { error: err instanceof Error ? err.message : String(err) })
    return new Response(JSON.stringify({ error: "Invalid request" }), {
      status: 400,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    })
  }
}

function isRateLimitError(err: any): boolean {
  if (!err) return false
  if (err.status === 429 || err.statusCode === 429) return true
  // Groq sends 413 for TPM rate limits (request too large / token budget exceeded)
  if (err.status === 413 || err.statusCode === 413) {
    if (typeof err.responseBody === "string" && err.responseBody.includes("rate_limit_exceeded")) return true
    if (typeof err.message === "string" && err.message.toLowerCase().includes("request too large")) return true
  }
  // Check nested cause (AI SDK wraps provider errors)
  if (err.cause && isRateLimitError(err.cause)) return true
  // Check AI SDK error data (e.g. APICallError stores parsed body in .data)
  if (err.data?.error?.code === 429 || err.data?.error?.status === "RESOURCE_EXHAUSTED") return true
  if (err.data?.error?.code === "rate_limit_exceeded") return true
  // Check responseBody string for quota errors
  if (typeof err.responseBody === "string" && (err.responseBody.includes("RESOURCE_EXHAUSTED") || err.responseBody.includes("quota") || err.responseBody.includes("rate_limit_exceeded"))) return true
  if (typeof err.message === "string") {
    const lower = err.message.toLowerCase()
    return lower.includes("rate limit") || lower.includes("rate_limit") || lower.includes("ratelimit") || lower.includes("429") ||
           lower.includes("resource_exhausted") || lower.includes("quota exceeded") || lower.includes("quota_exceeded") ||
           lower.includes("request too large")
  }
  return false
}

function isServiceUnavailableError(err: any): boolean {
  if (!err) return false
  if (err.status === 503 || err.statusCode === 503) return true
  if (err.cause && isServiceUnavailableError(err.cause)) return true
  if (err.data?.error?.code === 503 || err.data?.error?.status === "UNAVAILABLE") return true
  if (typeof err.responseBody === "string" && err.responseBody.includes("UNAVAILABLE")) return true
  if (typeof err.message === "string") {
    const lower = err.message.toLowerCase()
    return lower.includes("unavailable") || lower.includes("high demand") || lower.includes("overloaded")
  }
  return false
}

function isInvalidArgumentError(err: any): boolean {
  if (!err) return false
  if (err.status === 400 || err.statusCode === 400) {
    const msg = (err.message || err.data?.error?.message || String(err)).toLowerCase()
    return msg.includes("invalid argument") || msg.includes("invalid_argument")
  }
  if (err.cause && isInvalidArgumentError(err.cause)) return true
  const msg = (err.message || String(err)).toLowerCase()
  return msg.includes("invalid argument") || msg.includes("invalid_argument")
}

function extractRetryAfter(err: any): number | null {
  if (err.headers?.get?.("Retry-After")) {
    const val = parseInt(err.headers.get("Retry-After"), 10)
    if (!isNaN(val)) return val
  }
  if (err.retryAfter && typeof err.retryAfter === "number") return err.retryAfter
  const text = typeof err.responseBody === "string" ? err.responseBody : (err.message || "")
  const match = text.match(/retry\s*in\s*([\d.]+)\s*s/i) || text.match(/"retryDelay":\s*"([\d.]+)s?"/i)
  if (match && match[1]) {
    const val = Math.ceil(parseFloat(match[1]))
    if (!isNaN(val) && val > 0) return val
  }
  return null
}

/**
 * Gemini 3 models require valid 'thoughtSignature' on replayed tool calls created
 * by Gemini. Fake signatures like "skip_thought_signature_validator" cause Gemini
 * to reject the request with "Request contains an invalid argument." This function
 * strips fake signatures (keeping real ones) and removes any stale providerMetadata
 * that may have been persisted from earlier buggy runs.
 */
export function ensureGeminiThoughtSignatures(messages: any[]): any[] {
  return messages.map((msg) => {
    if (msg.role !== "assistant" || !Array.isArray(msg.content)) {
      return msg
    }
    let modified = false
    const newContent = msg.content.map((part: any) => {
      if (part.type !== "tool-call" && part.type !== "functionCall") {
        return part
      }

      const hasGoogleProviderOptions = part.providerOptions?.google
      const hasProviderMetadata = part.providerMetadata

      if (!hasGoogleProviderOptions && !hasProviderMetadata) {
        return part
      }

      let cleanPart = { ...part }
      modified = true

      if (part.providerOptions?.google) {
        const { thoughtSignature, ...restGoogle } = part.providerOptions.google
        if (thoughtSignature === "skip_thought_signature_validator") {
          cleanPart = {
            ...cleanPart,
            providerOptions: {
              ...part.providerOptions,
              google: Object.keys(restGoogle).length > 0 ? restGoogle : undefined,
            },
          }
        }
      }

      if (part.providerMetadata?.google) {
        const { thoughtSignature: _ts, ...restMeta } = part.providerMetadata.google
        cleanPart = {
          ...cleanPart,
          providerMetadata: {
            ...part.providerMetadata,
            google: Object.keys(restMeta).length > 0 ? restMeta : undefined,
          },
        }
      } else if (part.providerMetadata) {
        cleanPart = { ...cleanPart, providerMetadata: undefined }
      }

      return cleanPart
    })
    return modified ? { ...msg, content: newContent } : msg
  })
}

/**
 * Strips all providerOptions and providerMetadata from message parts.
 * These are AI SDK internal fields that should never be re-sent to the API —
 * stale fake thoughtSignatures persisted in the database from earlier buggy
 * runs cause Gemini to reject requests with "invalid argument".
 */
export function stripProviderMetadata(messages: any[]): any[] {
  return messages.map((msg) => {
    if (!msg || typeof msg !== "object" || !Array.isArray(msg.content)) {
      return msg
    }
    let modified = false
    const newContent = msg.content.map((part: any) => {
      if (!part || typeof part !== "object") return part
      const hasProviderOptions = "providerOptions" in part
      const hasProviderMetadata = "providerMetadata" in part
      if (!hasProviderOptions && !hasProviderMetadata) return part
      modified = true
      const cleanPart = { ...part }
      delete cleanPart.providerOptions
      delete cleanPart.providerMetadata
      return cleanPart
    })
    return modified ? { ...msg, content: newContent } : msg
  })
}

/**
 * AI SDK v7 response.messages may include internal fields (id, providerMetadata, etc.)
 * that the SDK rejects on re-input. Strip everything except standard CoreMessage fields.
 */
/**
 * AI SDK v7 response.messages returns messages in the standardized ModelMessage format.
 * The schema uses `input` (not `args`) for tool-call parts and `output` (not `result`)
 * for tool-result parts. `output` must follow the outputSchema discriminated union:
 *   { type: "text", value: string } | { type: "json", value: unknown } | ...
 *
 * This function cleans up any SDK-internal fields while preserving the correct schema.
 */
function cleanResponseMessages(messages: any[]): any[] {
  return messages.map((msg) => {
    if (!msg || typeof msg !== "object") return msg
    const clean: Record<string, unknown> = { role: msg.role }

    if (msg.role === "tool") {
      if (Array.isArray(msg.content)) {
        clean.content = msg.content.map((part: any) => {
          if (!part || typeof part !== "object") return part
          const cleanPart: Record<string, unknown> = {
            type: "tool-result",
            toolCallId: part.toolCallId || part.id || "",
            toolName: part.toolName || part.name || "unknown",
          }
          if (part.output) {
            cleanPart.output = part.output
          } else {
            cleanPart.output = {
              type: "json",
              value: part.result ?? part.response ?? null,
            }
          }
          return cleanPart
        })
      } else if (typeof msg.content === "string") {
        clean.content = msg.content
      }
    } else if (msg.role === "assistant") {
      if (Array.isArray(msg.content)) {
        clean.content = msg.content.flatMap((part: any) => {
          if (!part || typeof part !== "object") return []
          if (part.type === "tool-call" || part.type === "functionCall") {
            const cleanPart: Record<string, unknown> = {
              type: "tool-call",
              toolCallId: part.toolCallId || part.id || "",
              toolName: part.toolName || part.name || "",
            }
            if (part.input !== undefined) {
              cleanPart.input = part.input
            } else {
              cleanPart.input = part.args ?? {}
            }
            return [cleanPart]
          }
          if (part.type === "text") {
            return [{
              type: "text",
              text: part.text || "",
            }]
          }
          if (part.type === "reasoning") {
            return []
          }
          if (part.type === "file") {
            return [{
              type: "file",
              data: part.data ?? "",
              mediaType: part.mediaType ?? "application/octet-stream",
              ...(part.filename ? { filename: part.filename } : {}),
            }]
          }
          return [{ type: part.type, text: part.text ?? "" }]
        })
      } else if (typeof msg.content === "string") {
        clean.content = msg.content
      }
    } else if (msg.role === "user") {
      if (Array.isArray(msg.content)) {
        const textParts: string[] = []
        for (const part of msg.content) {
          if (!part || typeof part !== "object") continue
          if (part.type === "text" && typeof part.text === "string") {
            textParts.push(part.text)
          } else {
            textParts.push("[attachment]")
          }
        }
        clean.content = textParts.join("\n") || "[empty message]"
      } else {
        clean.content = typeof msg.content === "string" ? msg.content : String(msg.content ?? "")
      }
    }
    return clean
  })
}

export function sanitizeMessagesForLLM(messages: any[]): any[] {
  const len = messages.length
  return messages.map((msg, idx) => {
    if (!msg || typeof msg !== "object") return msg
    const isPastTurn = idx < len - 2

    // Sanitize string content
    if (typeof msg.content === "string") {
      let content = msg.content
      if (content.includes("data:image/")) {
        content = content.replace(/data:image\/[a-zA-Z0-9+\/]+;base64,[a-zA-Z0-9+\/=]+/g, "[image base64 hidden]")
      }
      return { ...msg, content }
    }

    // Sanitize array content (tool calls, results, and user content with images/files)
    if (Array.isArray(msg.content)) {
      // User messages with image/file content parts — flatten to text-only to
      // avoid SDK schema validation errors (binary data becomes undefined after JSON roundtrip)
      if (msg.role === "user") {
        const textParts: string[] = []
        for (const part of msg.content) {
          if (!part || typeof part !== "object") continue
          if (part.type === "text" && typeof part.text === "string") {
            textParts.push(part.text)
          } else if (part.type === "image" || part.type === "file") {
            textParts.push("[attachment]")
          }
        }
        const combined = textParts.join("\n") || "[empty message]"
        return { ...msg, content: combined }
      }

      const sanitizedParts = msg.content.flatMap((part: any) => {
        if (!part || typeof part !== "object") return []

        if (part.type === "reasoning") return []

        if ((part.type === "tool-call" || part.type === "functionCall") && isPastTurn) {
          const toolName = part.toolName || part.name
          const blocks = part.input?.blocks || part.args?.blocks
          if (toolName === "setBlocks" && blocks) {
            return [{
              ...part,
              input: { blocksCount: blocks.length, note: "blocks array omitted in past history to conserve tokens" },
            }]
          }
        }

        if ((part.type === "tool-result" || part.type === "functionResponse") && isPastTurn) {
          const toolName = part.toolName || part.name
          const blocks = part.output?.value?.blocks || part.result?.blocks
          if (blocks && Array.isArray(blocks)) {
            return [{
              ...part,
              output: { type: "json", value: { blocksCount: blocks.length, status: "updated" } },
            }]
          }
        }

        // Strip non-standard result field from tool-call parts (legacy data
        // from the old askUser answer injection) to prevent SDK warnings.
        if (part.type === "tool-call" || part.type === "functionCall") {
          const { result: _, ...rest } = part
          return [rest]
        }
        return [part]
      })
      return { ...msg, content: sanitizedParts }
    }

    return msg
  })
}

function compactMessagesForLLM(messages: any[], sessionBlocks?: any[]): any[] {
  if (!Array.isArray(messages) || messages.length <= 6) {
    return messages
  }

  // Find a safe start index for recent messages so we don't break assistant tool-call / tool-result pairs
  let recentStartIndex = Math.max(1, messages.length - 4)

  // If recentStartIndex lands on a tool response or tool-result message, back up to include its preceding assistant message
  while (recentStartIndex > 1) {
    const msg = messages[recentStartIndex]
    const isToolMsg = msg?.role === "tool" || (Array.isArray(msg?.content) && msg.content.some((p: any) => p?.type === "tool-result" || p?.type === "functionResponse"))
    if (isToolMsg) {
      recentStartIndex--
    } else {
      break
    }
  }

  const firstMsg = messages[0]
  const recentMessages = messages.slice(recentStartIndex)
  const middleMessages = messages.slice(1, recentStartIndex)

  if (middleMessages.length === 0) {
    return messages
  }

  // Extract user prompts from middle messages to preserve intent history
  const userPrompts: string[] = []
  for (const msg of middleMessages) {
    if (msg.role === "user" && typeof msg.content === "string" && !msg.content.startsWith("SYSTEM")) {
      const text = msg.content.trim()
      if (text) {
        const truncated = text.length > 100 ? text.slice(0, 100) + "..." : text
        userPrompts.push(truncated)
      }
    }
  }

  // Include a rich snapshot of code/math block content from the current session
  // so the agent doesn't hallucinate content when the actual setBlocks calls are compacted away.
  const blockContentHints: string[] = []
  if (sessionBlocks) {
    for (const b of sessionBlocks) {
      if (!b || typeof b !== "object") continue
      const d = (b as any).data
      if (!d) continue
      if (b.type === "code" && typeof d.code === "string" && d.code.trim()) {
        const snippet = d.code.length > 1500 ? d.code.slice(0, 1500) + "... [truncated]" : d.code
        blockContentHints.push(`code block ${b.id}${b.name ? ` ("${b.name}")` : ""}:\n${snippet}`)
      } else if (b.type === "math" && typeof d.equation === "string" && d.equation.trim()) {
        blockContentHints.push(`math block ${b.id}: equation = ${d.equation}`)
      }
    }
  }

  const blockHintSection = blockContentHints.length > 0
    ? "\nCURRENT CODE/MATH BLOCK CONTENT (DO NOT overwrite or hallucinate — inspect or use readBlock if needed):\n" + blockContentHints.join("\n---\n")
    : ""

  const summaryText = userPrompts.length > 0
    ? "SYSTEM CONTEXT COMPACTION: " + middleMessages.length + " past messages compacted to conserve token budget. Previous user requests executed: [" + userPrompts.join("; ") + "]. The current block IDs and types are listed in the system prompt. CRITICAL: If modifying existing code or math blocks, call readBlock(id) or readBlocks() to inspect full content before editing." + blockHintSection
    : "SYSTEM CONTEXT COMPACTION: " + middleMessages.length + " past messages compacted to conserve token budget. The current block IDs and types are listed in the system prompt. CRITICAL: If modifying existing code or math blocks, call readBlock(id) or readBlocks() to inspect full content before editing." + blockHintSection

  const compactedSummary = {
    role: "user",
    content: summaryText,
  }

  return [firstMsg, compactedSummary, ...recentMessages]
}

function validId(id: unknown): id is string {
  return typeof id === "string" && id.length > 0
}

function ensureToolCallPairing(messages: any[]): any[] {
  const toolCallIds = new Set<string>()
  const callToName = new Map<string, string>()

  for (const msg of messages) {
    if (msg?.role === "assistant" && Array.isArray(msg.content)) {
      for (const part of msg.content) {
        if (part?.type === "tool-call" && validId(part.toolCallId)) {
          toolCallIds.add(part.toolCallId)
          if (part.toolName) callToName.set(part.toolCallId, part.toolName)
        }
      }
    }
  }

  for (const msg of messages) {
    if (msg?.role === "tool" && Array.isArray(msg.content)) {
      for (const part of msg.content) {
        if (part?.type === "tool-result" && toolCallIds.has(part.toolCallId)) {
          toolCallIds.delete(part.toolCallId)
        }
      }
    }
  }

  if (toolCallIds.size === 0) return messages

  const result = [...messages]
  for (const id of toolCallIds) {
    result.push({
      role: "tool",
      content: [{
        type: "tool-result",
        toolCallId: id,
        toolName: callToName.get(id) || "unknown",
        output: { type: "json", value: { status: "recovered", note: "[Tool result recovered by safety check]" } },
      }],
    })
  }
  return result
}

export function repairToolCallPairing(messages: any[]): any[] {
  if (!Array.isArray(messages) || messages.length === 0) return messages

  const knownToolCallIds = new Set<string>()
  const knownResultCallIds = new Set<string>()
  const toolIdToName = new Map<string, string>()

  // Pass 1: Collect all valid tool call IDs, result IDs, and tool names
  for (const msg of messages) {
    if (!msg || typeof msg !== "object") continue
    if (msg.role === "assistant") {
      if (Array.isArray(msg.tool_calls)) {
        for (const tc of msg.tool_calls) {
          if (validId(tc?.id)) {
            knownToolCallIds.add(tc.id)
            if (tc?.function?.name) toolIdToName.set(tc.id, tc.function.name)
          }
        }
      }
      if (Array.isArray(msg.content)) {
        for (const part of msg.content) {
          if (part && typeof part === "object") {
            const tcId = part.toolCallId || part.id || part.call_id
            if ((part.type === "tool-call" || part.type === "functionCall") && validId(tcId)) {
              knownToolCallIds.add(tcId)
              const name = part.toolName || part.name || part.function?.name
              if (name) toolIdToName.set(tcId, name)
            }
          }
        }
      }
    } else if (msg.role === "tool") {
      const tcId = msg.tool_call_id || msg.toolCallId
      if (validId(tcId)) knownResultCallIds.add(tcId)
      if (Array.isArray(msg.content)) {
        for (const part of msg.content) {
          if (part && typeof part === "object" && (part.type === "tool-result" || part.type === "functionResponse")) {
            const partTcId = part.toolCallId || part.id || part.call_id
            if (validId(partTcId)) knownResultCallIds.add(partTcId)
          }
        }
      }
    } else if (Array.isArray(msg.content)) {
      for (const part of msg.content) {
        if (part && typeof part === "object" && (part.type === "tool-result" || part.type === "functionResponse")) {
          const tcId = part.toolCallId || part.id || part.call_id
          if (validId(tcId)) knownResultCallIds.add(tcId)
        }
      }
    }
  }

  // Pass 2: Filter orphaned tool results AND supply dummy tool-results for orphaned assistant tool-calls
  const repaired: any[] = []
  for (const msg of messages) {
    if (!msg || typeof msg !== "object") continue

    if (msg.role === "tool") {
      const tcId = msg.tool_call_id || msg.toolCallId
      if (validId(tcId) && !knownToolCallIds.has(tcId)) {
        continue
      }
    }

    if (Array.isArray(msg.content)) {
      const filteredParts = msg.content.filter((part: any) => {
        if (!part || typeof part !== "object") return true
        if (part.type === "tool-call" || part.type === "functionCall") {
          const tcId = part.toolCallId || part.id || part.call_id
          if (!validId(tcId)) return false
          return true
        }
        if (part.type === "tool-result" || part.type === "functionResponse") {
          const tcId = part.toolCallId || part.id || part.call_id
          if (!validId(tcId)) return false
          if (!knownToolCallIds.has(tcId)) return false
        }
        return true
      })

      if (filteredParts.length === 0 && msg.role === "tool") {
        continue
      }

      repaired.push({ ...msg, content: filteredParts })
    } else {
      repaired.push(msg)
    }

    if (msg.role === "assistant") {
      const toolCallIdsInMsg: { id: string; name: string }[] = []
      if (Array.isArray(msg.tool_calls)) {
        for (const tc of msg.tool_calls) {
          if (validId(tc?.id)) toolCallIdsInMsg.push({ id: tc.id, name: tc?.function?.name || "unknown" })
        }
      }
      if (Array.isArray(msg.content)) {
        for (const part of msg.content) {
          if (part && typeof part === "object") {
            const tcId = part.toolCallId || part.id || part.call_id
            if ((part.type === "tool-call" || part.type === "functionCall") && validId(tcId)) {
              const name = part.toolName || part.name || part.function?.name || "unknown"
              if (!toolCallIdsInMsg.some(tc => tc.id === tcId)) {
                toolCallIdsInMsg.push({ id: tcId, name })
              }
            }
          }
        }
      }
      for (const { id, name } of toolCallIdsInMsg) {
        if (!knownResultCallIds.has(id)) {
          repaired.push({
            role: "tool",
            content: [{
              type: "tool-result",
              toolCallId: id,
              toolName: name,
              output: { type: "json", value: { status: "trimmed", note: "[Tool execution completed or trimmed from context]" } },
            }],
          })
          knownResultCallIds.add(id)
        }
      }
    }
  }

  return repaired
}

// Fallback model chains for free users — tried in order before giving up
const FREE_GEMINI_MODELS = ["gemini-3.5-flash-lite"]

function getModel(
  env: Env,
  userKeys?: { geminiApiKey?: string; openAiApiKey?: string },
  userPlan: string = "anonymous",
  apiKeyOverride?: string,
  geminiModelOverride?: string,
  useOpenAI?: boolean,
  useCheapModel?: boolean,
  explicitModelName?: string,
) {
  if (useOpenAI) {
    const openAiKey = apiKeyOverride || userKeys?.openAiApiKey || env.OPENAI_API_KEY
    const openai = createOpenAI({ apiKey: openAiKey })
    return openai(explicitModelName ?? (useCheapModel ? "gpt-5.4-nano" : "gpt-5.4-mini"))
  }

  const geminiKey = apiKeyOverride || userKeys?.geminiApiKey || env.GEMINI_API_KEY
  const google = createGoogleGenerativeAI({ apiKey: geminiKey })
  const geminiModel = explicitModelName ?? geminiModelOverride ?? "gemini-3.5-flash-lite"
  return google(geminiModel)
}

// SYNC with src/types/block.ts:getDefaultData when adding/removing block types
function getDefaultData(type: string): Record<string, unknown> {
  switch (type) {
    case "cover":
      return { title: "", author: "", subject: "", date: "", college: "", registrationNumber: "", lines: [], variant: "" }
    case "section":
      return { heading: "", content: "", variant: "", alignment: "left", level: 1 }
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
    default:
      return {}
  }
}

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

  // Check for common LaTeX patterns that Typst doesn't accept
  const latexPatterns = [
    { pattern: /\\\\[a-zA-Z]+/, hint: "Use Typst math syntax (e.g. 'frac(a,b)' not '\\frac{a}{b}', 'sum_(i=1)^n' not '\\sum_{i=1}^{n}')" },
    { pattern: /\\\(|\\\)/, hint: "Use $...$ for inline math, not \\(...\\)" },
    { pattern: /\\\[|\\\]/, hint: "Use $...$ or $$...$$ for display math, not \\[...\\]" },
    { pattern: /\\begin\{|\\end\{/, hint: "Use Typst functions like 'matrix(a,b;c,d)' not \\begin{matrix}...\\end{matrix}" },
    { pattern: /\\text\{/, hint: "Use quotes for text in math: `\"text\"` not `\\text{text}`" },
    { pattern: /\\displaystyle/, hint: "Typst doesn't need \\displaystyle" },
  ]

  for (const { pattern, hint } of latexPatterns) {
    if (pattern.test(equation)) {
      throw new Error(`SYSTEM ERROR: Math block "${blockLabel}" contains LaTeX syntax. ${hint}. Rewrite the equation using Typst math syntax only.`)
    }
  }

  // Check for common LaTeX function names with backslash
  const latexFunctions = /\\[a-z]+/i
  const match = equation.match(latexFunctions)
  if (match) {
    throw new Error(`SYSTEM ERROR: Math block "${blockLabel}" contains LaTeX syntax: '${match[0]}'. Typst math does not use backslash commands. Use Typst function names like 'frac', 'sum', 'integral', 'sqrt', 'sin', 'cos', 'alpha', 'beta' WITHOUT backslashes. Rewrite the entire equation in Typst format.`)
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

const BLOCK_DATA_FIELDS: Record<string, Set<string>> = {
  cover: new Set(["title", "author", "registrationNumber", "subject", "college", "date", "lines", "variant"]),
  section: new Set(["heading", "content", "variant", "alignment", "level"]),
  code: new Set(["language", "code", "variant"]),
  image: new Set(["caption", "width", "alignment", "borderRadius", "file", "preview", "description", "ocrText"]),
  problem: new Set(["number", "question", "solution", "variant"]),
  table: new Set(["caption", "headers", "rows", "showHeader", "variant"]),
  toc: new Set(["title"]),
  appendix: new Set(["title", "content"]),
  hr: new Set(["variant"]),
  pagebreak: new Set([]),
  math: new Set(["equation", "isBlock", "caption"]),
  barchart: new Set(["title", "labels", "datasets", "caption", "alignment", "colors", "barBorderRadius", "showValues"]),
  callout: new Set(["content", "variant"]),
  blockquote: new Set(["quote", "citation", "variant"]),
  definition: new Set(["term", "definition", "variant"]),
  contact: new Set(["name", "title", "email", "phone", "location", "links", "layout"]),
  experience: new Set(["company", "location", "role", "startDate", "endDate", "isCurrent", "description", "bullets", "technologies"]),
  education: new Set(["school", "degree", "field", "startDate", "endDate", "gpa", "honors", "relevantCoursework"]),
  project: new Set(["name", "role", "url", "description", "technologies", "bullets", "startDate", "endDate"]),
}

function normalizeBlockData(type: string, data?: Record<string, unknown>): Record<string, unknown> {
  const norm = { ...(data ?? {}) }

  if (type === "section") {
    if (!norm.heading) {
      const h = norm.title || norm.subheading || norm.subject || norm.name || norm.header
      if (h) norm.heading = String(h)
    }
    delete norm.title
    delete norm.subheading
    delete norm.subject
    delete norm.header

    if (!norm.content) {
      const c = norm.text || norm.body || norm.description || norm.markdown || norm.details || norm.value
      if (c) norm.content = String(c)
    }
    delete norm.text
    delete norm.body
    delete norm.description
    delete norm.markdown
    delete norm.details
    delete norm.value

    if (norm.level !== undefined) {
      const parsedLevel = parseInt(String(norm.level), 10)
      norm.level = !isNaN(parsedLevel) && parsedLevel >= 1 && parsedLevel <= 6 ? parsedLevel : 1
    }
    if (norm.alignment && !["left", "center", "right"].includes(String(norm.alignment))) {
      norm.alignment = "left"
    }
  } else if (type === "code") {
    if (!norm.code) {
      const c = norm.text || norm.content || norm.source || norm.snippet || norm.value
      if (c) norm.code = String(c)
    }
    delete norm.text
    delete norm.content
    delete norm.source
    delete norm.snippet

    if (!norm.language && norm.lang) {
      norm.language = String(norm.lang)
      delete norm.lang
    }
  } else if (type === "math") {
    if (!norm.equation) {
      const eq = norm.formula || norm.latex || norm.typst || norm.math || norm.code || norm.expression || norm.content
      if (eq) norm.equation = String(eq)
    }
    delete norm.formula
    delete norm.latex
    delete norm.typst
    delete norm.math
    delete norm.code
    delete norm.expression
    delete norm.content
  } else if (type === "problem") {
    if (!norm.question) {
      const q = norm.problem || norm.title || norm.heading || norm.prompt || norm.statement || norm.task
      if (q) norm.question = String(q)
    }
    delete norm.title
    delete norm.heading
    delete norm.prompt
    delete norm.statement
    delete norm.task

    if (!norm.solution) {
      const s = norm.answer || norm.explanation || norm.content || norm.result || norm.code
      if (s) norm.solution = String(s)
    }
    delete norm.answer
    delete norm.explanation
    delete norm.content
    delete norm.result
  } else if (type === "callout") {
    if (!norm.content) {
      const c = norm.text || norm.message || norm.body
      if (c) norm.content = String(c)
    }
    delete norm.text
    delete norm.message
    delete norm.body
  } else if (type === "blockquote") {
    if (!norm.quote) {
      const q = norm.content || norm.text || norm.body
      if (q) norm.quote = String(q)
    }
    if (!norm.citation) {
      const c = norm.author || norm.source
      if (c) norm.citation = String(c)
    }
    delete norm.text
    delete norm.body
    delete norm.author
    delete norm.source
  } else if (type === "definition") {
    if (!norm.term) {
      const t = norm.title || norm.name || norm.word || norm.concept
      if (t) norm.term = String(t)
    }
    if (!norm.definition) {
      const d = norm.content || norm.text || norm.meaning || norm.description
      if (d) norm.definition = String(d)
    }
    delete norm.title
    delete norm.name
    delete norm.word
    delete norm.concept
    delete norm.text
    delete norm.meaning
  } else if (type === "appendix") {
    if (!norm.title) {
      const t = norm.heading || norm.name
      if (t) norm.title = String(t)
    }
    if (!norm.content) {
      const c = norm.text || norm.body
      if (c) norm.content = String(c)
    }
    delete norm.heading
    delete norm.text
    delete norm.body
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
    delete norm.fullName
    delete norm.person
    delete norm.displayName
  } else if (type === "experience") {
    if (!norm.company) {
      const c = norm.organization || norm.employer || norm.workplace || norm.org || norm.companyName
      if (c) norm.company = String(c)
    }
    delete norm.organization
    delete norm.employer
    delete norm.workplace
    delete norm.org
    delete norm.companyName

    if (!norm.role) {
      const r = norm.position || norm.title || norm.jobTitle || norm.job
      if (r) norm.role = String(r)
    }
    delete norm.position
    delete norm.jobTitle
    delete norm.job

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
    delete norm.institution
    delete norm.university
    delete norm.college
    delete norm.schoolName

    if (!norm.degree) {
      const d = norm.major || norm.qualification || norm.program || norm.deg
      if (d) norm.degree = String(d)
    }
    delete norm.major
    delete norm.qualification
    delete norm.program
    delete norm.deg
  } else if (type === "project") {
    if (!norm.name) {
      const n = norm.projectName || norm.title || norm.app || norm.repo
      if (n) norm.name = String(n)
    }
    delete norm.projectName
    delete norm.app
    delete norm.repo

    if (norm.description && !norm.bullets?.length) {
      const desc = String(norm.description)
      const lines = desc.split("\n").filter(Boolean)
      if (lines.length > 1) norm.bullets = lines
    }
  }

  return sanitizeBlockDataFields(type, norm)
}

function sanitizeBlockDataFields(blockType: string, data: Record<string, unknown>): Record<string, unknown> {
  const validFields = BLOCK_DATA_FIELDS[blockType]
  if (!validFields) return data
  const clean: Record<string, unknown> = {}
  for (const k of Object.keys(data)) {
    if (validFields.has(k)) {
      clean[k] = data[k]
    }
  }
  return clean
}

function executeTool(
  name: string,
  rawArgs: Record<string, unknown> | null | undefined,
  session: Session,
): Record<string, unknown> {
  const args = rawArgs || {}

  // Validate any incoming block data to catch remaining LLM JSON newline encoding errors
  validateBlocksForEscapedNewlines(name, rawArgs)

  switch (name) {
    case "setBlocks": {
      const rawBlocks = args.blocks as Array<Record<string, unknown>> | undefined
      const processedBlocks = (rawBlocks ?? []).map((b) => {
        const data = normalizeBlockData((b.type as string) || "", (b.data as Record<string, unknown>) || {})
        if ((b.type as string) === "math" && typeof data.equation === "string") {
          validateMathEquation(data.equation, (b.name as string) || "untitled")
        }
        return { ...b, data }
      })

      // Check 1: Auto-reconcile and protect existing image blocks from silent removal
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
            const bCap = typeof b.data?.caption === "string" ? b.data.caption.toLowerCase().trim() : ""

            matchIdx = unassignedImages.findIndex((img: any) => {
              const imgName = typeof img.name === "string" ? img.name : ""
              const imgClean = imgName ? cleanName(imgName) : ""
              const imgCap = typeof img.data?.caption === "string" ? img.data.caption.toLowerCase().trim() : ""

              if (bClean && imgClean && bClean === imgClean) return true
              if (bClean && imgClean && bClean.length >= 4 && imgClean.length >= 4 && (bClean.includes(imgClean) || imgClean.includes(bClean))) return true
              if (bCap && imgCap && bCap === imgCap) return true
              return false
            })

            if (matchIdx === -1 && unassignedImages.length === 1) {
              const newImageCount = processedBlocks.filter((pb) => pb.type === "image").length
              if (newImageCount === 1 && bClean && !bCap) matchIdx = 0
            }
          }

          if (matchIdx !== -1) {
            const matchedImg = unassignedImages[matchIdx] as any
            b.id = matchedImg.id
            if (!b.name && matchedImg.name) b.name = matchedImg.name
            b.data = {
              ...(matchedImg.data as Record<string, unknown>),
              ...(b.data as Record<string, unknown>),
            }
            unassignedImages.splice(matchIdx, 1)
          }
        }

        const lastUserMsg = [...session.messages].reverse().find((m) => m.role === "user" && (typeof m.content !== "string" || !m.content.startsWith("SYSTEM")))?.content
        const userText = typeof lastUserMsg === "string" ? lastUserMsg.toLowerCase() : ""
        const isNegated = /\b(don'?t|do not|never|avoid|keep|save|preserve)\b/.test(userText)
        const isExplicitRemove = !isNegated && /\b(remove|delete|drop|clear|wipe|erase|trash)\s+(the\s+)?(image|photo|picture|figure|illustration|graphic|file)s?\b/.test(userText)

        if (unassignedImages.length > 0) {
          const newImageCount = processedBlocks.filter((b: any) => b.type === "image").length
          if (!isExplicitRemove && newImageCount > 0) {
            for (const img of unassignedImages) {
              processedBlocks.push({ ...(img as any), data: { ...(img as any).data } })
            }
          }
        }
      }

      // Check 2: Guard against silently overwriting code/math blocks with empty content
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
              throw new Error("SYSTEM ERROR: setBlocks would overwrite existing code block '" + (eId as string) + "' with different content. Current code content: \"" + snippet + "\". Call readBlock('" + eId + "') first to inspect the full content, then include the EXACT same code in your setBlocks call. If you need to modify it, use updateBlock instead.")
            }
          }
          if (existing.type === "math" && typeof existingData.equation === "string" && existingData.equation.trim().length > 5) {
            const newEq = typeof newData.equation === "string" ? newData.equation.trim() : ""
            if (newEq !== existingData.equation.trim()) {
              throw new Error("SYSTEM ERROR: setBlocks would overwrite existing math block '" + (eId as string) + "' with a different equation. Use updateBlock to modify math equations, or include the EXACT original equation in setBlocks. Current equation: \"" + existingData.equation + "\"")
            }
          }
        }
      }

      if (rawBlocks) {
        const ids = processedBlocks.map(b => b.id as string).filter(Boolean)
        const uniqueIds = new Set(ids)
        if (uniqueIds.size !== ids.length) {
          throw new Error("Duplicate block IDs detected in setBlocks. Each block must have a unique ID.")
        }
      }

      session.blocks = processedBlocks.map((b) => {
        const rawData = b.data as Record<string, unknown> | undefined
        const data = rawData && Object.keys(rawData).length > 0
          ? { ...getDefaultData(b.type as string), ...rawData }
          : getDefaultData(b.type as string)
        const id = (typeof b.id === "string" && b.id.trim()) ? (b.id as string) : crypto.randomUUID()
        return { ...b, data, id }
      })
      return { blocks: session.blocks }
    }
    case "addBlock": {
      const id = crypto.randomUUID()
      const rawData = normalizeBlockData(args.type as string, args.data as Record<string, unknown> | undefined)
      if (args.type === "math" && typeof rawData.equation === "string") {
        validateMathEquation(rawData.equation, args.name as string || "untitled")
      }
      const data = Object.keys(rawData).length > 0
        ? { ...getDefaultData(args.type as string), ...rawData }
        : getDefaultData(args.type as string)
      session.blocks = [
        ...session.blocks,
        { id, type: args.type, data, ...(args.name ? { name: args.name as string } : {}), ...(args.disabled ? { disabled: true } : {}) },
      ]
      return { blocks: session.blocks }
    }
    case "insertBlock": {
      const id = crypto.randomUUID()
      const rawData = normalizeBlockData(args.type as string, args.data as Record<string, unknown> | undefined)
      if (args.type === "math" && typeof rawData.equation === "string") {
        validateMathEquation(rawData.equation, args.name as string || "untitled")
      }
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
          return { blocks: session.blocks }
        } else {
          const availableIds = session.blocks.map((b) => "'" + (b as Record<string, unknown>).id + "'").join(", ")
          throw new Error("insertBlock failed: targetBlockId '" + targetBlockId + "' not found! Available IDs: " + availableIds + ".")
        }
      }

      session.blocks = [...session.blocks, newBlock]
      return { blocks: session.blocks }
    }
    case "patchBlockContent": {
      const blockId = String(args.blockId).replace(/,+$/, "").trim()
      const index = session.blocks.findIndex((b) => (b as Record<string, unknown>).id === blockId)
      if (index === -1) {
        const availableIds = session.blocks.map((b) => "'" + (b as Record<string, unknown>).id + "'").join(", ")
        throw new Error("Block with id '" + blockId + "' not found! Available IDs: " + availableIds + ".")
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
        throw new Error("patchBlockContent failed: targetText '" + targetText + "' was not found in block '" + blockId + "'. Current content of field '" + (existingField || "content") + "' is: \"" + previewVal + "\"")
      }

      // Replace only the first occurrence — replaceAll risks clobbering repeated variable names in code
      const idx = (data[targetField] as string).indexOf(targetText)
      data[targetField] = (data[targetField] as string).slice(0, idx) + replacementText + (data[targetField] as string).slice(idx + targetText.length)
      session.blocks[index] = { ...block, data }
      return { blocks: session.blocks }
    }
    case "updateBlock": {
      const blockId = String(args.blockId).replace(/,+$/, "").trim()
      if (!blockId || blockId === "undefined" || blockId === "null") {
        const availableIds = session.blocks.map((b) => "'" + (b as Record<string, unknown>).id + "'").join(", ")
        throw new Error("updateBlock requires a valid blockId. Available IDs: " + availableIds + ". Call readBlocks() to get correct IDs before editing.")
      }
      const index = session.blocks.findIndex((b) => (b as Record<string, unknown>).id === blockId)
      if (index === -1) {
        const availableIds = session.blocks.map((b) => "'" + (b as Record<string, unknown>).id + "'").join(", ")
        throw new Error("Block with id '" + blockId + "' not found! Available IDs: " + availableIds + ". Call readBlocks() to get the correct block IDs before editing. If you are trying to add a brand-new block (not edit an existing one), use 'insertBlock' or 'addBlock' instead.")
      }
      const block = session.blocks[index] as Record<string, unknown>
      const blockType = block.type as string
      const rawData = normalizeBlockData(blockType, args.data as Record<string, unknown> | undefined)
      if (blockType === "math" && typeof rawData.equation === "string") {
        validateMathEquation(rawData.equation, (block.name as string) || "untitled")
      }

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
        if (alias in inputData) {
          delete existingData[alias]
        }
      }

      const merged = { ...existingData, ...rawData }
      const cleanData = sanitizeBlockDataFields(blockType, merged)

      session.blocks[index] = {
        ...block,
        ...(args.name !== undefined ? { name: args.name as string } : {}),
        ...(args.disabled !== undefined ? { disabled: args.disabled as boolean } : {}),
        data: cleanData,
      }
      return { blocks: session.blocks }
    }
    case "removeBlock": {
      const blockId = String(args.blockId ?? "").replace(/,+$/, "").trim()
      if (!blockId || blockId === "undefined" || blockId === "null") {
        const availableIds = session.blocks.map((b) => "'" + (b as Record<string, unknown>).id + "'").join(", ")
        throw new Error("removeBlock requires a valid blockId. Available IDs: " + availableIds + ". Call readBlocks() to get correct IDs.")
      }
      const index = session.blocks.findIndex((b) => (b as Record<string, unknown>).id === blockId)
      if (index === -1) {
        const availableIds = session.blocks.map((b) => "'" + (b as Record<string, unknown>).id + "'").join(", ")
        throw new Error("Block with id '" + blockId + "' not found! Available IDs: " + availableIds + ".")
      }
      session.blocks = session.blocks.filter(
        (b) => (b as Record<string, unknown>).id !== blockId,
      )
      return { blocks: session.blocks }
    }
    case "reorderBlocks": {
      const ids = args.blockIds as string[] | undefined
      if (!ids) return { blocks: session.blocks }
      const allIds = new Set(session.blocks.map((b) => (b as Record<string, unknown>).id as string))
      const providedIds = new Set(ids)
      for (const id of allIds) {
        if (!providedIds.has(id)) {
          throw new Error("Block with id '" + id + "' is missing from reorderBlocks. You must provide ALL block IDs.")
        }
      }
      if (ids.length !== allIds.size) {
        throw new Error("reorderBlocks received " + ids.length + " IDs but there are " + allIds.size + " blocks. You must provide exactly ALL block IDs.")
      }
      const orderMap: Record<string, number> = {}
      ids.forEach((id, i) => {
        orderMap[id] = i
      })
      session.blocks = [...session.blocks].sort((a, b) => {
        return (
          orderMap[(a as Record<string, unknown>).id as string] -
          orderMap[(b as Record<string, unknown>).id as string]
        )
      })
      return { blocks: session.blocks }
    }
    case "setTitle": {
      const newTitle = String(args.title ?? "").trim()
      if (!newTitle) {
        throw new Error("setTitle requires a non-empty title string.")
      }
      if (newTitle.length < 3) {
        throw new Error("SYSTEM ERROR: Title '" + newTitle + "' is too short (" + newTitle.length + " chars). Use a descriptive 2-5 word title. Build your document blocks FIRST, then call setTitle with a specific, meaningful title. If you're not sure, skip setTitle and focus on building blocks.")
      }
      const hasContentBlocks = (session.blocks ?? []).some((b: any) => {
        if (!b?.data) return false
        if (b.type === "section" && typeof b.data.content === "string" && b.data.content.trim().length > 20) return true
        if (b.type === "code" && typeof b.data.code === "string" && b.data.code.trim().length > 10) return true
        if (b.type === "problem" && typeof b.data.question === "string" && b.data.question.trim().length > 10) return true
        if (b.type === "cover" && typeof b.data.title === "string" && b.data.title.trim()) return true
        if (b.type === "appendix" && typeof b.data.content === "string" && b.data.content.trim().length > 20) return true
        return false
      })
      if (!hasContentBlocks) {
        throw new Error("SYSTEM ERROR: Cannot set title before building document blocks. Build and populate your blocks FIRST using setBlocks/addBlock/updateBlock, then call setTitle with a specific, concise (2-5 word) title.")
      }
      const genericPattern = /^(document|assignment|report|lab report|research paper|thesis|resume|untitled|my document|paper|essay|project|note|article|draft)$/i
      if (genericPattern.test(newTitle)) {
        throw new Error("SYSTEM ERROR: Title '" + newTitle + "' is too generic. Use a specific, descriptive title that reflects the document's actual topic (e.g. 'Photosynthesis Lab Report', 'Roman Empire Essay'). Build your blocks first, then pick a meaningful title.")
      }
      session.title = newTitle
      return { title: session.title }
    }
    case "setPdfOption": {
      let parsedValue: unknown = args.value
      if (typeof args.value === "string") {
        if (args.value === "true") parsedValue = true
        else if (args.value === "false") parsedValue = false
        else if (!isNaN(Number(args.value)) && args.value.trim() !== "") parsedValue = Number(args.value)
      }
      session.pdfOptions = {
        ...session.pdfOptions,
        [args.key as string]: parsedValue,
      }
      return { pdfOptions: session.pdfOptions }
    }
    case "readBlocks": {
      let blocks = [...session.blocks]
      const ids = args.ids as string[] | undefined
      const type = args.type as string | undefined
      const search = args.search as string | undefined
      if (ids && ids.length > 0) {
        blocks = blocks.filter((b) => ids.includes((b as Record<string, unknown>).id as string))
      }
      if (type) {
        blocks = blocks.filter((b) => (b as Record<string, unknown>).type === type)
      }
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
        return { ...rest, data: restData }
      })
      return { count: result.length, blocks: result }
    }
    case "readBlock": {
      const id = String(args.id ?? "")
      const block = session.blocks.find((b) => (b as Record<string, unknown>).id === id)
      if (!block) {
        const availableIds = session.blocks.map((b) => "'" + (b as Record<string, unknown>).id + "'").join(", ")
        throw new Error("Block with id '" + id + "' not found. Available IDs: " + availableIds + ". Do NOT guess block IDs. Call readBlocks() to inspect all document blocks in a single call.")
      }
      const bAny = block as any
      const { data, ...rest } = bAny
      if (!data) return { block: { ...rest, data: {} } }
      const { preview, file, ...restData } = data
      return { block: { ...rest, data: restData } }
    }
    default:
      throw new Error("Unknown tool: " + name)
  }
}

const BlockTypeEnum = z.enum([
  "cover",
  "section",
  "code",
  "image",
  "problem",
  "table",
  "toc",
  "appendix",
  "hr",
  "pagebreak",
  "math",
  "barchart",
  "callout",
  "blockquote",
  "definition",
  "contact",
  "experience",
  "education",
  "project",
])

const BlockDataSchema = z.record(z.string(), z.unknown()).default({})

const setBlocksSchema = z.object({
  reasoning: z.string().optional(),
  blocks: z.array(
    z.object({
      id: z.string().optional(),
      type: BlockTypeEnum,
      name: z.string().optional(),
      disabled: z.boolean().optional(),
      data: BlockDataSchema,
    }),
  ),
})

const addBlockSchema = z.object({
  reasoning: z.string().optional(),
  type: BlockTypeEnum,
  name: z.string().optional(),
  disabled: z.boolean().optional(),
  data: BlockDataSchema,
})

const updateBlockSchema = z.object({
  reasoning: z.string().optional(),
  blockId: z.string().describe("The ID of the block to update"),
  name: z.string().optional().describe("New display name for the block"),
  disabled: z.boolean().optional().describe("Whether to exclude this block from PDF compilation"),
  data: BlockDataSchema,
})

const removeBlockSchema = z.object({
  blockId: z.string().describe("The ID of the block to remove")
})
const readBlocksSchema = z.object({
  ids: z.array(z.string()).optional().describe("Filter by specific block IDs"),
  type: z.string().optional().describe("Filter by block type (e.g. 'section', 'code', 'image')"),
  search: z.string().optional().describe("Search text in block name, content, or code"),
})
const readBlockSchema = z.object({
  id: z.string().describe("The block ID to read"),
})
const selectTemplateSchema = z.object({
  templateId: z.string().describe("The template ID to use (e.g. 'lab-report', 'research-paper', 'resume', 'thesis-chapter', 'custom')"),
})
const reorderBlocksSchema = z.object({ blockIds: z.array(z.string()) })
const setTitleSchema = z.object({ title: z.string() })
const setPdfOptionSchema = z.object({ key: z.string(), value: z.string().describe("The option value as a string (will be cast if boolean or number)") })

// Plain JSON Schema objects for tool parameters (avoids zod3-to-json-schema Zod v4 incompatibility)
const BLOCK_TYPES = ["cover", "section", "code", "image", "problem", "table", "toc", "appendix", "hr", "pagebreak", "math",
  "barchart", "callout", "blockquote", "definition", "contact", "experience", "education", "project"] as const

const blockSchemas = [
  { type: "cover", props: { title: { type: "string" }, author: { type: "string" }, subject: { type: "string" }, date: { type: "string" }, college: { type: "string" }, registrationNumber: { type: "string" }, variant: { type: "string" }, lines: { type: "array", items: { type: "object", properties: { label: { type: "string" }, value: { type: "string" } }, required: ["label", "value"] } } } },
  { type: "section", props: { heading: { type: "string" }, content: { type: "string" }, variant: { type: "string" }, alignment: { type: "string", enum: ["left", "center", "right"] }, level: { type: "number", minimum: 1, maximum: 6 } } },
  { type: "code", props: { language: { type: "string" }, code: { type: "string" }, variant: { type: "string" } } },
  { type: "image", props: { caption: { type: "string" }, width: { type: "string" }, alignment: { type: "string", enum: ["left", "center", "right"] }, borderRadius: { type: "number", minimum: 0, maximum: 50 } } },
  { type: "problem", props: { number: { type: "number" }, question: { type: "string" }, solution: { type: "string" }, variant: { type: "string" } } },
  { type: "table", props: { caption: { type: "string" }, headers: { type: "array", items: { type: "string" } }, rows: { type: "array", items: { type: "array", items: { type: "string" } } }, showHeader: { type: "boolean" }, variant: { type: "string" } } },
  { type: "toc", props: { title: { type: "string" } } },
  { type: "appendix", props: { title: { type: "string" }, content: { type: "string" } } },
  { type: "hr", props: { variant: { type: "string" } } },
  { type: "pagebreak", props: {} },
  { type: "math", props: { equation: { type: "string" }, isBlock: { type: "boolean" }, caption: { type: "string" } } },
  { type: "barchart", props: { title: { type: "string" }, labels: { type: "array", items: { type: "string" } }, datasets: { type: "array", items: { type: "object", properties: { label: { type: "string" }, data: { type: "array", items: { type: "number" } } }, required: ["label", "data"] } }, caption: { type: "string" }, colors: { type: "array", items: { type: "string" } }, alignment: { type: "string", enum: ["left", "center", "right"] }, barBorderRadius: { type: "number" }, showValues: { type: "boolean" } } },
  { type: "callout", props: { content: { type: "string" }, variant: { type: "string", enum: ["info", "warning", "tip", "danger", "note"] } } },
  { type: "blockquote", props: { quote: { type: "string" }, citation: { type: "string" }, variant: { type: "string", enum: ["bordered", "minimal"] } } },
  { type: "definition", props: { term: { type: "string" }, definition: { type: "string" }, variant: { type: "string", enum: ["inline", "card"] } } },
  { type: "contact", props: { name: { type: "string" }, title: { type: "string" }, email: { type: "string" }, phone: { type: "string" }, location: { type: "string" }, links: { type: "array", items: { type: "object", properties: { label: { type: "string" }, url: { type: "string" } }, required: ["label", "url"] } }, layout: { type: "string", enum: ["horizontal", "stacked"] } } },
  { type: "experience", props: { company: { type: "string" }, location: { type: "string" }, role: { type: "string" }, startDate: { type: "string" }, endDate: { type: "string" }, isCurrent: { type: "boolean" }, description: { type: "string" }, bullets: { type: "array", items: { type: "string" } }, technologies: { type: "array", items: { type: "string" } } } },
  { type: "education", props: { school: { type: "string" }, degree: { type: "string" }, field: { type: "string" }, startDate: { type: "string" }, endDate: { type: "string" }, gpa: { type: "string" }, honors: { type: "string" }, relevantCoursework: { type: "string" } } },
  { type: "project", props: { name: { type: "string" }, role: { type: "string" }, url: { type: "string" }, description: { type: "string" }, technologies: { type: "array", items: { type: "string" } }, bullets: { type: "array", items: { type: "string" } }, startDate: { type: "string" }, endDate: { type: "string" } } }
];

const typedBlockAnyOf = blockSchemas.map(b => ({
  type: "object",
  properties: {
    id: { type: "string" },
    type: { const: b.type },
    name: { type: "string" },
    disabled: { type: "boolean" },
    data: { type: "object", properties: b.props }
  },
  required: ["type", "data"]
})) as any[];

const typedBlockJsonSchema = { anyOf: typedBlockAnyOf } as const;

const blockDataJsonSchema = { type: "object" } as const

const setBlocksJsonSchema = {
  type: "object",
  properties: {
    reasoning: { type: "string" },
    blocks: { type: "array", items: typedBlockJsonSchema },
  },
  required: ["reasoning", "blocks"],
} as const

const addBlockJsonSchema = {
  type: "object",
  properties: {
    reasoning: { type: "string" },
    type: { type: "string", enum: BLOCK_TYPES },
    name: { type: "string" },
    disabled: { type: "boolean" },
    data: blockDataJsonSchema,
  },
  required: ["reasoning", "type", "data"],
} as const

const insertBlockJsonSchema = {
  type: "object",
  properties: {
    reasoning: { type: "string" },
    type: { type: "string", enum: BLOCK_TYPES },
    targetBlockId: { type: "string" },
    position: { type: "string", enum: ["before", "after"] },
    name: { type: "string" },
    disabled: { type: "boolean" },
    data: blockDataJsonSchema,
  },
  required: ["reasoning", "type", "data"],
} as const

const updateBlockJsonSchema = {
  type: "object",
  properties: {
    reasoning: { type: "string" },
    blockId: { type: "string" },
    name: { type: "string" },
    disabled: { type: "boolean" },
    data: blockDataJsonSchema,
  },
  required: ["reasoning", "blockId", "data"],
} as const

const patchBlockContentJsonSchema = {
  type: "object",
  properties: {
    reasoning: { type: "string" },
    blockId: { type: "string" },
    targetText: { type: "string" },
    replacementText: { type: "string" },
    field: { type: "string" },
  },
  required: ["reasoning", "blockId", "targetText", "replacementText"],
} as const

const removeBlockJsonSchema = {
  type: "object",
  properties: { blockId: { type: "string" } },
  required: ["blockId"],
} as const

const selectTemplateJsonSchema = {
  type: "object",
  properties: {
    templateId: { type: "string", enum: ["lab-report", "research-paper", "resume", "thesis-chapter", "custom"] },
  },
  required: ["templateId"],
} as const

const reorderBlocksJsonSchema = {
  type: "object",
  properties: { blockIds: { type: "array", items: { type: "string" } } },
  required: ["blockIds"],
} as const

const setTitleJsonSchema = {
  type: "object",
  properties: { title: { type: "string" } },
  required: ["title"],
} as const

const setPdfOptionJsonSchema = {
  type: "object",
  properties: { key: { type: "string" }, value: { type: "string" } },
  required: ["key", "value"],
} as const

const readBlocksJsonSchema = {
  type: "object",
  properties: {
    ids: { type: "array", items: { type: "string" } },
    type: { type: "string" },
    search: { type: "string" },
  },
} as const

const readBlockJsonSchema = {
  type: "object",
  properties: { id: { type: "string" } },
  required: ["id"],
} as const

const askUserJsonSchema = {
  type: "object",
  properties: {
    question: { type: "string" },
    options: { type: "array", items: { type: "string" } },
    allowCustom: { type: "boolean" },
  },
  required: ["question"],
} as const

const completeJsonSchema = {
  type: "object",
  properties: {
    changesMade: { type: "array", items: { type: "string" } },
    validation: { type: "string" },
    message: { type: "string" },
  },
  required: ["changesMade", "validation", "message"],
} as const

function summarizeBlocks(blocks: any[]): string {
  return blocks.map((b: any) => `${b.type}${b.name ? `("${b.name}")` : ""}${b.disabled ? "[disabled]" : ""}`).join(" → ")
}

const safe = (v: any, max = 500) => { const s = JSON.stringify(v); return s ? s.slice(0, max) : String(s) }

function createTools(
  env: Env,
  userKeys: UserKeys,
  session: Session,
  send: (data: unknown) => Promise<void>,
  writer: WritableStreamDefaultWriter,
  logger: Logger,
  initialBlocks: string,
  onDocEdited?: () => void,
) {
  let docEditedInTurn = false
  const markDocEdited = () => {
    docEditedInTurn = true
    onDocEdited?.()
  }

  const logTool = (name: string, args: any, result?: any) => {
    logger.info(`[TOOL] ${name}`, {
      args: safe(args, 500),
      blockCount: session.blocks?.length,
      blockOrder: summarizeBlocks(session.blocks ?? []),
    })
  }

  return {
    setBlocks: tool({
      description: "Replace all blocks with a new set.",
      inputSchema: jsonSchema(setBlocksJsonSchema),
      execute: async (rawArgs) => {
        try {
          markDocEdited()
          const parsed = setBlocksSchema.parse(rawArgs)
          // Use raw (un-Zod-defaulted) blocks for field validation
          const result = executeTool("setBlocks", { blocks: rawArgs.blocks ?? [] }, session)
          await send({ type: "tool_call", name: "setBlocks", args: rawArgs }).catch(() => {})
          await send({ type: "state_update", ...result }).catch(() => {})
          logTool("setBlocks", rawArgs, result)
          return result
        } catch (e: any) {
          logger.error("setBlocks tool error", { error: e.message || String(e), rawArgs: JSON.stringify(rawArgs) })
          throw e
        }
      },
    }),
    addBlock: tool({
      description: "Append a new block at the end of the document.",
      inputSchema: jsonSchema(addBlockJsonSchema),
      execute: async (rawArgs) => {
        try {
          markDocEdited()
          const parsed = addBlockSchema.parse(rawArgs)
          // Use raw (un-Zod-defaulted) data for field validation,
          // otherwise BlockDataSchema fills defaults for ALL block types
          const result = executeTool("addBlock", { type: parsed.type, data: rawArgs.data ?? {}, disabled: rawArgs.disabled }, session)
          await send({
            type: "tool_call",
            name: "addBlock",
            args: rawArgs,
          }).catch(() => {})
          await send({ type: "state_update", ...result }).catch(() => {})
          logTool("addBlock", rawArgs, result)
          return result
        } catch (e: any) {
          logger.error("addBlock tool error", { error: e.message || String(e), rawArgs: JSON.stringify(rawArgs) })
          throw e
        }
      },
    }),
    insertBlock: tool({
      description: "Insert a new block before or after an existing block.",
      inputSchema: jsonSchema(insertBlockJsonSchema),
      execute: async (rawArgs) => {
        try {
          markDocEdited()
          const result = executeTool("insertBlock", rawArgs, session)
          await send({ type: "tool_call", name: "insertBlock", args: rawArgs }).catch(() => {})
          await send({ type: "state_update", ...result }).catch(() => {})
          logTool("insertBlock", rawArgs, result)
          return result
        } catch (e: any) {
          logger.error("insertBlock tool error", { error: e.message || String(e), rawArgs: JSON.stringify(rawArgs) })
          throw e
        }
      },
    }),
    updateBlock: tool({
      description: "Update fields of a block by ID.",
      inputSchema: jsonSchema(updateBlockJsonSchema),
      execute: async (rawArgs) => {
        try {
          markDocEdited()
          const parsed = updateBlockSchema.parse(rawArgs)
          // Use raw (un-Zod-defaulted) data for field validation
          const result = executeTool("updateBlock", { blockId: parsed.blockId, data: rawArgs.data ?? {}, disabled: rawArgs.disabled }, session)
          await send({
            type: "tool_call",
            name: "updateBlock",
            args: rawArgs,
          }).catch(() => {})
          await send({ type: "state_update", ...result }).catch(() => {})
          logTool("updateBlock", rawArgs, result)
          return result
        } catch (e: any) {
          logger.error("updateBlock tool error", { error: e.message || String(e), rawArgs: JSON.stringify(rawArgs) })
          throw e
        }
      },
    }),
    patchBlockContent: tool({
      description: "Search-and-replace text inside a block without rewriting the whole thing.",
      inputSchema: jsonSchema(patchBlockContentJsonSchema),
      execute: async (rawArgs) => {
        try {
          markDocEdited()
          const result = executeTool("patchBlockContent", rawArgs, session)
          await send({ type: "tool_call", name: "patchBlockContent", args: rawArgs }).catch(() => {})
          await send({ type: "state_update", ...result }).catch(() => {})
          return result
        } catch (e: any) {
          logger.error("patchBlockContent tool error", { error: e.message || String(e), rawArgs: JSON.stringify(rawArgs) })
          throw e
        }
      },
    }),
    removeBlock: tool({
      description: "Remove a block by ID.",
      inputSchema: jsonSchema(removeBlockJsonSchema),
      execute: async (rawArgs) => {
        try {
          markDocEdited()
          const parsed = removeBlockSchema.parse(rawArgs)
          const blockId = parsed.blockId || parsed.id || ""
          const result = executeTool("removeBlock", { blockId }, session)
          await send({
            type: "tool_call",
            name: "removeBlock",
            args: rawArgs,
          }).catch(() => {})
          await send({ type: "state_update", ...result }).catch(() => {})
          logTool("removeBlock", rawArgs, result)
          return result
        } catch (e: any) {
          logger.error("removeBlock tool error", { error: e.message || String(e), rawArgs: JSON.stringify(rawArgs) })
          throw e
        }
      },
    }),
    reorderBlocks: tool({
      description: "Reorder blocks by providing the full ordered list of block IDs.",
      inputSchema: jsonSchema(reorderBlocksJsonSchema),
      execute: async (rawArgs) => {
        markDocEdited()
        const { blockIds } = reorderBlocksSchema.parse(rawArgs)
        const result = executeTool("reorderBlocks", { blockIds }, session)
        await send({
          type: "tool_call",
          name: "reorderBlocks",
          args: rawArgs,
        }).catch(() => {})
        await send({ type: "state_update", ...result }).catch(() => {})
        logTool("reorderBlocks", rawArgs, result)
        return result
      },
    }),
    setTitle: tool({
      description: "Set the document title.",
      inputSchema: jsonSchema(setTitleJsonSchema),
      execute: async (rawArgs) => {
        const { title } = setTitleSchema.parse(rawArgs)
        const result = executeTool("setTitle", { title }, session)
        await send({ type: "tool_call", name: "setTitle", args: rawArgs }).catch(() => {})
        await send({ type: "state_update", ...result }).catch(() => {})
        logTool("setTitle", rawArgs, result)
        return result
      },
    }),
    setPdfOption: tool({
      description: "Set a PDF formatting option.",
      inputSchema: jsonSchema(setPdfOptionJsonSchema),
      execute: async (rawArgs) => {
        const { key, value } = setPdfOptionSchema.parse(rawArgs)
        const result = executeTool("setPdfOption", { key, value }, session)
        await send({
          type: "tool_call",
          name: "setPdfOption",
          args: rawArgs,
        }).catch(() => {})
        await send({ type: "state_update", ...result }).catch(() => {})
        logTool("setPdfOption", rawArgs, result)
        return result
      },
    }),
    selectTemplate: tool({
      description: "Select a template and populate the document with its block presets. This tool is for INITIALIZING brand-new documents ONLY—do NOT call on documents with existing content.",
      inputSchema: jsonSchema(selectTemplateJsonSchema),
      execute: async (rawArgs) => {
        const templateId = rawArgs?.templateId
        if (!templateId || !TEMPLATES[templateId]) {
          throw new Error("Missing or invalid templateId" + (templateId ? ": '" + templateId + "'" : "") + ". Available: " + Object.keys(TEMPLATES).join(", ") + ". Call askUser to ask the user what type of document they want.")
        }
        const template = TEMPLATES[templateId]
        const hasContentBlocks = (session.blocks ?? []).some((b: any) =>
          b?.type && b.type !== "pagebreak" && b.type !== "hr" && b.data &&
          Object.values(b.data).some((v: any) => typeof v === "string" && v.trim().length > 0)
        )
        if (hasContentBlocks) {
          throw new Error("SYSTEM ERROR: Cannot call selectTemplate on a document that already has content blocks. Use addBlock/insertBlock/updateBlock to modify the existing document instead.")
        }
        const newBlocks = template.blockPresets.map((preset: any) => ({
          id: crypto.randomUUID(),
          type: preset.type,
          data: { ...getDefaultData(preset.type), ...preset.data },
        }))
        session.blocks = newBlocks
        markDocEdited()
        await send({ type: "tool_call", name: "selectTemplate", args: rawArgs }).catch(() => {})
        await send({ type: "state_update", blocks: session.blocks, title: session.title, pdfOptions: session.pdfOptions }).catch(() => {})
        return {
          templateId,
          name: template.name,
          description: template.description,
          blocks: session.blocks,
        }
      },
    }),
    compileDocument: tool({
      description: "Compile to check for errors.",
      inputSchema: jsonSchema({
        type: "object",
        properties: {
          reasoning: { type: "string" },
        },
        required: ["reasoning"],
      }),
      execute: async (rawArgs) => {
        session.status = "waiting"
        await send({
          type: "compile_request",
          sessionId: session.id,
          disabledBlockIds: [],
          blocks: session.blocks,
          title: session.title,
          pdfOptions: session.pdfOptions,
          args: rawArgs,
        }).catch(() => {})
        return { status: "waiting" }
      },
    }),
    readBlocks: tool({
      description: "Read blocks with optional filters (IDs, type, or text search).",
      inputSchema: jsonSchema(readBlocksJsonSchema),
      execute: async (rawArgs) => {
        const result = executeTool("readBlocks", rawArgs, session)
        logger.info("[TOOL] readBlocks", { args: safe(rawArgs, 300), matchCount: (result as any)?.blocks?.length ?? (result as any)?.length ?? 0 })
        return result
      },
    }),
    readBlock: tool({
      description: "Read a single block by ID.",
      inputSchema: jsonSchema(readBlockJsonSchema),
      execute: async (rawArgs) => {
        const result = executeTool("readBlock", rawArgs, session)
        logger.info("[TOOL] readBlock", { args: safe(rawArgs, 200), found: !!(result as any)?.data || !!(result as any)?.id })
        return result
      },
    }),
    askUser: tool({
      description: "Ask the user a question.",
      inputSchema: jsonSchema(askUserJsonSchema),
      execute: async (rawArgs) => {
        const question = rawArgs?.question ?? "Please provide more information."
        const options = rawArgs?.options as string[] | undefined
        const allowCustom = rawArgs?.allowCustom as boolean | undefined
        session.status = "waiting"
        await send({
          type: "question",
          question,
          options: options?.length ? options : undefined,
          allowCustom: allowCustom ?? true,
          sessionId: session.id,
        }).catch(() => {})
        return { status: "waiting" }
      },
    }),
    complete: tool({
      description: "Finalize with self-validation.",
      inputSchema: jsonSchema(completeJsonSchema),
      execute: async (rawArgs) => {
        const lastUserMsg = [...session.messages].reverse().find((m) => m.role === "user" && (typeof m.content !== "string" || !m.content.startsWith("SYSTEM")))?.content
        const userText = typeof lastUserMsg === "string" ? lastUserMsg.trim() : ""
        const isGreetingOrQuery = (text: string): boolean => {
          const t = text.trim().toLowerCase()
          if (!t) return true
          const greetings = ["hi", "hello", "hey", "yo", "hallo", "good morning", "good afternoon", "good evening", "howdy", "what's up", "sup", "help"]
          if (greetings.includes(t) || greetings.some((g) => t.startsWith(g + " ") || t.startsWith(g + "!") || t.startsWith(g + "."))) {
            return true
          }
          const affirmations = ["thanks", "thank you", "looks good", "ok", "okay", "perfect", "great", "awesome", "sure", "yes", "no", "nice", "done", "got it", "all set", "that's it", "that's all", "that's everything", "i'm done", "finished", "all done", "no more changes", "looks great", "looks perfect", "good to go", "ready to go"]
          if (affirmations.some((a) => t.includes(a))) {
            return true
          }
          if (t.endsWith("?") || t.startsWith("what") || t.startsWith("why") || t.startsWith("how") || t.startsWith("can you") || t.startsWith("is ")) {
            return true
          }
          return false
        }
        // Guard fires whether blocks exist or not — an empty doc is still a missed request
        if (!docEditedInTurn && userText && !isGreetingOrQuery(userText)) {
          throw new Error("SYSTEM ERROR: You called 'complete' without executing any document editing tools (setBlocks, addBlock, updateBlock, reorderBlocks) in this turn. The user requested: \"" + userText + "\". First use readBlock/readBlocks to inspect the current document, then call the necessary editing tool(s) to fulfill the request.")
        }
        // Validate no image blocks were silently dropped
        const initialImages: { id: string; name?: string }[] = JSON.parse(initialBlocks).filter((b: any) => b?.type === "image")
        const currentImageIds = new Set((session.blocks ?? []).filter((b: any) => b?.type === "image").map((b: any) => b.id))
        const missingImages = initialImages.filter((img) => !currentImageIds.has(img.id))
        if (missingImages.length > 0) {
          // Also check the last user message for explicit remove intent
          const lastUserMsg = [...session.messages].reverse().find((m) => m.role === "user" && (typeof m.content !== "string" || !m.content.startsWith("SYSTEM")))?.content
          const userText = typeof lastUserMsg === "string" ? lastUserMsg.toLowerCase() : ""
          // Only treat as explicit removal if the removal word is near image-related context
          // to avoid false positives (e.g. "remove the typo" should not bypass the image guard).
          const hasRemoveIntent = /\b(remove|delete|wipe|erase|nuke|discard|trash)\b/i.test(userText) && (
            /\b(image|picture|photo|screenshot|diagram|figure|illustration|graphic|drawing)\b/i.test(userText) ||
            /\b(all|every|each|those|these)\b.{0,30}\b(remove|delete|wipe|erase|nuke|discard|trash)\b/i.test(userText) ||
            /\b(remove|delete|wipe|erase|nuke|discard|trash)\b.{0,30}\b(all|every|each|everything)\b/i.test(userText)
          )
          if (!hasRemoveIntent) {
            const missingInfo = missingImages.map((img) => img.name ? ("'" + img.name + "' (id: " + img.id + ")") : ("id: " + img.id)).join(", ")
            throw new Error("SYSTEM ERROR: You are completing the document but existing image block(s) [" + missingInfo + "] are no longer in the document. Use askUser to ask the user whether they want to remove these image(s). If the user says yes, call setBlocks/updateBlock without them and then call complete again. If the user says no or doesn't respond, add them back first.")
          }
        }

        const message = rawArgs?.message ?? "Document completed!"
        const sessionTitle = await generateAiSessionSummary(env, userKeys, session)
        session.title = sessionTitle
        logger.info("[COMPLETE]", {
          validation: rawArgs?.validation,
          blockCount: (session.blocks ?? []).length,
          blockOrder: summarizeBlocks(session.blocks ?? []),
          title: session.title,
          sessionTitle,
        })
        session.status = "complete"
        await send({
          type: "complete",
          message,
          sessionId: session.id,
          blocks: session.blocks,
          title: session.title,
          sessionTitle,
          pdfOptions: session.pdfOptions,
          args: rawArgs,
        }).catch(() => {})
        return { status: "complete" }
      },
    }),
  }
}

async function runAgentLoop(
  env: Env,
  session: Session,
  userId: string,
  send: (data: unknown) => Promise<void>,
  writer: WritableStreamDefaultWriter,
  userKeys: { geminiApiKey?: string; openAiApiKey?: string } | undefined,
  userPlan: string,
  logger: Logger,
  useOpenAI: boolean,
  budgetRemaining: number = 0,
  taskComplexity: TaskComplexity = "simple",
  didReserve: boolean = false,
  forceCheapModel: boolean = false,
  explicitModelName?: string,
  reasoningEffort?: "none" | "low" | "medium" | "high" | "xhigh" | "max",
): Promise<void> {
  logger.info("[AGENT START]", {
    sessionId: session.id,
    title: session.title,
    blockCount: (session.blocks ?? []).length,
    blockOrder: summarizeBlocks(session.blocks ?? []),
    messageCount: session.messages.length,
    userPlan,
    useOpenAI,
    budgetRemaining,
    complexity: taskComplexity,
  })
  const initialBlocks = JSON.stringify(session.blocks)
  const initialTitle = session.title
  const initialPdfOptions = JSON.stringify(session.pdfOptions)
  const initialMessagesLength = session.messages.length

  const maxRetries = 1

  const envGeminiKeys: string[] = userKeys?.geminiApiKey
    ? [userKeys.geminiApiKey]
    : typeof env.GEMINI_API_KEYS === "string"
      ? env.GEMINI_API_KEYS.split(",").map((k) => k.trim()).filter(Boolean)
      : env.GEMINI_API_KEY
        ? [env.GEMINI_API_KEY]
        : []

  const envOpenAIKeys: string[] = userKeys?.openAiApiKey
    ? [userKeys.openAiApiKey]
    : typeof env.OPENAI_API_KEYS === "string"
      ? env.OPENAI_API_KEYS.split(",").map((k) => k.trim()).filter(Boolean)
      : env.OPENAI_API_KEY
        ? [env.OPENAI_API_KEY]
        : []

  let attempt = 0
  let success = false
  let lastErrorMsg = ""
  let modelRateLimited = false
  let keyIndex = 0
  let geminiModelIndex = 0  // index into FREE_GEMINI_MODELS for 503 fallback
  let docEditedInTurn = false
  let triedMetadataCleanup = false

  while (!success) {
    try {
      // Reset state for retry — preserve modified blocks if edits were successfully applied
      if (attempt > 0) {
        if (lastErrorMsg !== "DID_NOT_CALL_COMPLETE" && !docEditedInTurn) {
          session.blocks = JSON.parse(initialBlocks)
          session.title = initialTitle
          session.pdfOptions = JSON.parse(initialPdfOptions)
        }
        session.messages = session.messages.slice(0, initialMessagesLength)
        session.status = "active"

        await send({ type: "state_update", blocks: session.blocks, title: session.title, pdfOptions: session.pdfOptions })
        // Build a code/math content snapshot so the agent doesn't re-hallucinate block content
        const contentHints: string[] = []
        for (const b of session.blocks ?? []) {
          const bAny = b as any
          if (bAny.type === "code" && typeof bAny.data?.code === "string" && bAny.data.code.trim()) {
            const snippet = bAny.data.code.length > 150 ? bAny.data.code.slice(0, 150) + "..." : bAny.data.code
            contentHints.push(`code block ${bAny.id}: ${snippet}`)
          } else if (bAny.type === "math" && typeof bAny.data?.equation === "string" && bAny.data.equation.trim()) {
            contentHints.push(`math block ${bAny.id}: ${bAny.data.equation}`)
          }
        }
        const contentNote = contentHints.length > 0
          ? "\nEXISTING BLOCK CONTENT (preserve exactly): " + contentHints.join(" | ")
          : ""
        const warningMsg = lastErrorMsg === "DID_NOT_CALL_COMPLETE"
          ? "SYSTEM WARNING: You made some changes but failed to call the 'complete' tool. You MUST call the 'complete' tool to validate your changes and finish your turn." + contentNote
          : "SYSTEM WARNING: You failed to make any changes to the document in the previous attempt. You MUST use tools like 'setBlocks', 'updateBlock', or 'addBlock' to make changes, or use 'askUser' if you need clarification. Do not just reply with text." + contentNote
        session.messages.push({
          role: "user",
          content: warningMsg
        })
      }

      if (useOpenAI && keyIndex >= envOpenAIKeys.length) {
        if (envGeminiKeys.length > 0) {
          logger.info("OpenAI keys exhausted or missing. Falling back to Gemini provider.", { keyIndex })
          useOpenAI = false
          keyIndex = 0
          attempt = 0
          continue
        }
        logger.info("All OpenAI API keys exhausted/rate-limited and no Gemini keys available", { keyIndex })
        throw new Error("MODEL_RATE_LIMITED")
      }
      if (!useOpenAI && keyIndex >= envGeminiKeys.length) {
        logger.info("All Gemini API keys exhausted/rate-limited", { keyIndex })
        throw new Error("MODEL_RATE_LIMITED")
      }

      const activeKeys = useOpenAI ? envOpenAIKeys : envGeminiKeys
      const currentKey = keyIndex < activeKeys.length ? activeKeys[keyIndex] : undefined
      const currentGeminiModel = useOpenAI
        ? undefined
        : FREE_GEMINI_MODELS[Math.min(geminiModelIndex, FREE_GEMINI_MODELS.length - 1)]
      logger.info("Calling getModel", { userPlan, provider: useOpenAI ? "openai" : "gemini", keyIndex, geminiModel: currentGeminiModel })

      const useCheapModel = explicitModelName ? false : (forceCheapModel || taskComplexity === "simple")

      const modelName = useOpenAI
        ? (explicitModelName ?? (useCheapModel ? "gpt-5.4-nano" : "gpt-5.4-mini"))

        : (explicitModelName ?? "gemini-3.5-flash-lite")
      const model = getModel(env, userKeys, userPlan, currentKey, currentGeminiModel, useOpenAI, useCheapModel, explicitModelName)

      const initialBlocksSnapshot = JSON.stringify(session.blocks)
        const tools = createTools(
          env,
          userKeys,
          session,
          send,
          writer,
          logger,
          initialBlocks,
          () => { docEditedInTurn = true },
        )

      const timeoutController = new AbortController()
      const overallTimeoutId = setTimeout(() => timeoutController.abort(), 120000)

      // Heartbeat interval — sends a keepalive so the client
      // knows the agent is still working during long model calls.
      // Reduced from 5s to 15s to minimize CPU waste on free plan.
      const HEARTBEAT_INTERVAL = 15000
      const heartbeatTimer = setInterval(() => {
        send({ type: "heartbeat", sessionId: session.id }).catch(() => {})
      }, HEARTBEAT_INTERVAL)

      // Send model info for the chat input badge
      send({
        type: "model_info",
        model: modelName,
        budget_remaining: budgetRemaining,
        complexity: taskComplexity,
      }).catch(() => {})

      let totalTokensUsed = 0
      let loopStep = 0
      try {
        let currentMessages = [...session.messages]

        // Planning phase for complex tasks — generate structured execution plan before loop
        let planText = ""
        if (taskComplexity === "complex") {
          try {
            const planningModel = getModel(env, userKeys, userPlan, currentKey, currentGeminiModel, useOpenAI, false, explicitModelName)
            const planBlockSummary = formatBlockSummary(session.blocks ?? [])
            const sanitizedPlanMsgs = sanitizeMessagesForLLM(session.messages)
            const compactedPlanMsgs = compactMessagesForLLM(sanitizedPlanMsgs, session.blocks ?? [])
            const repairedPlanMsgs = repairToolCallPairing(compactedPlanMsgs)
            const cleanedThoughtPlanMsgs = ensureGeminiThoughtSignatures(repairedPlanMsgs)
            const preparedPlanMsgs = ensureToolCallPairing(stripProviderMetadata(cleanedThoughtPlanMsgs))

            const planResult = await generateText({
              model: planningModel,
              system: PLANNING_SYSTEM_PROMPT,
              messages: [
                ...preparedPlanMsgs as any,
                { role: "user", content: `CURRENT DOCUMENT STATE:\nBlocks: ${JSON.stringify(planBlockSummary)}\n\nBased on the entire conversation history above, produce the step-by-step execution plan.` }
              ],
              temperature: isReasoningModel(explicitModelName || currentGeminiModel, reasoningEffort) ? undefined : 0.1,
              maxTokens: 1500,
              abortSignal: timeoutController.signal,
              providerOptions: makeProviderOptions(useOpenAI, reasoningEffort),
            })
            planText = planResult.text
            logger.info("[PLAN]", { plan: planText.slice(0, 1000) })
          } catch (err) {
            logger.warn("Planning phase failed, continuing without plan", { error: String(err) })
          }
        }

        const MAX_STEPS = 8;

        while (loopStep < MAX_STEPS && session.status !== "waiting" && session.status !== "complete") {
          loopStep++;
          logger.info("Agent loop step " + loopStep)

          // Show compact block summaries (id + type + title) instead of full data
          const blockSummary = formatBlockSummary(session.blocks ?? [])

          const blockTypeCounts: Record<string, number> = {}
          for (const b of session.blocks ?? []) {
            const type = (b as Record<string, unknown>).type as string
            blockTypeCounts[type] = (blockTypeCounts[type] || 0) + 1
          }
          const typeSummary = Object.entries(blockTypeCounts)
            .map(([t, c]) => c + " " + t + (c > 1 ? "s" : ""))
            .join(", ")

          const lastUserMsg = [...session.messages].reverse().find((m) => m.role === "user" && (typeof m.content !== "string" || !m.content.startsWith("SYSTEM")))?.content
          const userRequest = typeof lastUserMsg === "string" ? lastUserMsg.trim() : ""

          const defaultsStr = session.blockDefaults ? Object.entries(session.blockDefaults).map(([type, fields]) => {
            return "  " + type + ": " + JSON.stringify(fields)
          }).join("\n") : "  (none set)"

          const dynamicSystemPrompt = SYSTEM_PROMPT + "\n\n" +
"CURRENT DOCUMENT STATE:\n" +
"Title: " + session.title + "\n" +
"PDF Options: " + JSON.stringify(session.pdfOptions) + "\n" +
"Blocks: " + typeSummary + " (" + (session.blocks ?? []).length + " total)\n" +
"Block IDs: " + JSON.stringify(blockSummary) + "\n\n" +
"TASK CHECKLIST (copy this into your response and tailor specific action items for this request):\n" +
"User Request: \"" + userRequest.slice(0, 2000) + "\"\n" +
"Required actions (plan specific tasks then tick off):\n" +
"- [ ] Inspect existing document blocks\n" +
"- [ ] Plan specific edits for this request\n" +
"- [ ] Execute block operations\n" +
"- [ ] Verify requirements and call complete()\n\n" +
"Important Context:\n" +
"- The user can see the blocks and the generated PDF.\n" +
"- Use the block summaries above to know which IDs exist and what content/title they hold. Use 'readBlocks()' with no filter to inspect all blocks at once, or 'readBlock(id)' to inspect a single block.\n" +
"- BATCH READING: Do NOT call 'readBlock' repeatedly in a loop for multiple blocks. Always call 'readBlocks()' to inspect multiple blocks in a single tool call.\n" +
"- If you need to know what content is in a block, call 'readBlock' or 'readBlocks' first before editing.\n" +
"- CRITICAL: Before calling setBlocks on an existing document, ALWAYS call readBlock/readBlocks first to get the full data of any existing blocks (especially code blocks) that you need to preserve. Otherwise you will lose content.\n" +
"- setBlocks CONTENT GUARD: If the document already has code, image, or math blocks, do NOT use setBlocks at all — use addBlock/insertBlock/updateBlock/removeBlock instead. setBlocks will cause you to hallucinate their content.\n" +
"- If the document is mostly empty, use 'setBlocks' to construct the initial draft.\n" +
"- If the user wants to make a specific change, use 'updateBlock', 'addBlock', 'removeBlock', or 'reorderBlocks' instead of 'setBlocks'.\n" +
"- INSERTING HEADINGS/SECTIONS: To add a section heading BEFORE an existing block, use insertBlock(type: 'section', targetBlockId: '<id>', position: 'before'). Do NOT use addBlock (which only appends to the end). If there are 4 questions, you need 4 insertBlock calls.\n" +
"- BEFORE reorderBlocks: Call readBlocks() with no filter first to get ALL block IDs (including hr, pagebreak, image). You must provide every single ID or the call will fail.\n" +
"- You have the ability to reorder blocks! If you add a new block that belongs somewhere else in the flow, or if the current document order is unreasonable, decide on a reasonable order and use 'reorderBlocks' to fix it.\n" +
"- NEVER hallucinate block types that aren't defined.\n" +
"- UNIQUE CONTENT: Every single block you create or edit must contain unique and distinct content. Do NOT reuse, repeat, or copy-paste the same paragraphs or sentences across different blocks or sections. Each section must be written specifically and uniquely for its heading.\n" +
"- TITLE TIMING & QUALITY: Build/modify document blocks FIRST before calling 'setTitle'. Do NOT call 'setTitle' or change the document title if you do not have a reasonable, specific, concise title (2-5 words). Avoid generic titles like 'Document', 'Assignment', 'Lab Report', 'Untitled'.\n" +
"- USER DEFAULTS: The user has pre-configured default values for certain block fields, shown below. When creating new blocks (especially cover blocks), use these defaults for any field the user hasn't explicitly provided. The user's defaults are:\n" + defaultsStr + (planText ? "\n\nEXECUTION PLAN (follow this plan step by step):\n" + planText : "")

          const sanitizedMessages = sanitizeMessagesForLLM(currentMessages)
          const compactedMessages = compactMessagesForLLM(sanitizedMessages, session.blocks ?? [])
          const repairedMessages = repairToolCallPairing(compactedMessages)
          const cleanedThoughtMessages = ensureGeminiThoughtSignatures(repairedMessages)
          const preparedMessages = ensureToolCallPairing(stripProviderMetadata(cleanedThoughtMessages))

          logger.info("[STEP " + loopStep + " PROMPT]", {
            title: session.title,
            typeSummary,
            blockCount: (session.blocks ?? []).length,
            blockOrder: summarizeBlocks(session.blocks ?? []),
            userRequest: userRequest.slice(0, 300),
            messageCount: preparedMessages.length,
          })

          const result = streamText({
            model,
            system: dynamicSystemPrompt,
            messages: preparedMessages as any,
            tools: tools as any,
            toolChoice: "auto",
            temperature: isReasoningModel(explicitModelName || currentGeminiModel, reasoningEffort) ? undefined : 0.2,
            maxRetries: 0,
            abortSignal: timeoutController.signal,
            providerOptions: makeProviderOptions(useOpenAI, reasoningEffort),
          })

          let madeToolCall = false;
          const stepToolCalls: string[] = []

          // Per-step idle timeout — if no chunks arrive within 30s the
          // controller is aborted, causing the SDK to throw so the outer
          // catch can retry with key rotation / model fallback.
          // Uses a single setTimeout that resets on each chunk (no setInterval waste).
          const STREAM_IDLE_MS = 30000
          let streamIdleTimer: ReturnType<typeof setTimeout> | null = null
          const resetIdleTimer = () => {
            if (streamIdleTimer) clearTimeout(streamIdleTimer)
            streamIdleTimer = setTimeout(() => {
              logger.warn("Stream idle timeout reached, aborting step", {
                step: loopStep,
                idleMs: STREAM_IDLE_MS,
              })
              timeoutController.abort()
            }, STREAM_IDLE_MS)
          }
          resetIdleTimer()

          try {
            for await (const chunk of result.fullStream) {
              resetIdleTimer()
              if (chunk.type === "tool-call") {
                madeToolCall = true;
                const tc = chunk as any
                stepToolCalls.push(tc.toolName + "(" + safe(tc.args, 100) + ")")
              }
              if (chunk.type === "tool-result") {
                const tr = chunk as any
                logger.info("[STEP " + loopStep + " TOOL RESULT] " + tr.toolName, {
                  toolName: tr.toolName,
                  args: safe(tr.args, 200),
                  result: safe(tr.result, 200),
                })
              }
              if (chunk.type === "text-delta") {
                const text = (chunk as any).textDelta || (chunk as any).text;
                if (text && session.status !== "waiting" && session.status !== "complete") {
                  await send({ type: "text", content: text, sessionId: session.id }).catch(() => {})
                }
              }
              if (chunk.type === "tool-error") {
                const toolName = (chunk as any).toolName || "unknown tool"
                const errMsg = (chunk as any).error?.message || "empty arguments"
                logger.error("Agent tool error", { toolName, error: errMsg })
                try {
                  await send({ type: "tool_error", toolName, error: errMsg })
                  await send({ type: "text", content: "⚠️ I made a mistake while calling \"" + toolName + "\": " + errMsg + ". Let me fix that.", sessionId: session.id })
                } catch {}
              }
              if (chunk.type === "error") {
                // The AI SDK surfaces API errors (e.g. 429) as error chunks rather than throwing.
                // Rethrow immediately so the original error (with statusCode/data) reaches the outer
                // catch where isRateLimitError can detect it and trigger key rotation.
                throw (chunk as any).error
              }
            }
          } finally {
            if (streamIdleTimer) clearTimeout(streamIdleTimer)
          }

          const response = await result.response
          const stepUsage = await result.usage
          totalTokensUsed += stepUsage.totalTokens
          const inputTokens = stepUsage.promptTokens ?? 0
          const outputTokens = stepUsage.completionTokens ?? 0
          logger.info("[STEP " + loopStep + " DONE]", {
            toolCalls: stepToolCalls.join(", "),
            blockCount: (session.blocks ?? []).length,
            blockOrder: summarizeBlocks(session.blocks ?? []),
            messageCount: response.messages.length,
            status: session.status,
            inputTokens,
            outputTokens,
            tokensUsed: stepUsage.totalTokens,
            totalTokensUsed,
            model: modelName,
            complexity: taskComplexity,
          })
          const newMessages = cleanResponseMessages(response.messages)
          for (const msg of newMessages) {
            session.messages.push(msg)
            currentMessages.push(msg)
          }

          if (!madeToolCall) {
            const reqText = userRequest.trim().toLowerCase()
            const greetingsList = ["hi", "hello", "hey", "yo", "hallo", "good morning", "good afternoon", "good evening", "howdy", "what's up", "sup", "help", "thanks", "thank you"]
            const conversational = reqText.length < 150 && (
              greetingsList.includes(reqText) || greetingsList.some(g => reqText === g || reqText.startsWith(g + " ") || reqText.startsWith(g + "!") || reqText.startsWith(g + ".")) ||
              (reqText.endsWith("?") && !/\b(add|create|write|generate|make|insert|delete|remove|change|update|fix|format|reorder|move|rewrite)\b/i.test(reqText))
            )
            if (conversational) {
              logger.info("No tool calls this step (conversational), breaking agent loop")
              break
            }
            logger.info("No tool calls despite document request, injecting retry warning and continuing")
            const retryMsg = "SYSTEM: Your previous response contained text but no document-modifying tool calls. The user explicitly requested document changes — you MUST call the appropriate tools (setBlocks, addBlock, insertBlock, updateBlock, etc.) to fulfill the request. Do NOT respond with text alone."
            session.messages.push({ role: "user", content: retryMsg })
            currentMessages.push({ role: "user", content: retryMsg })
            continue
          }

        }
      } finally {
        clearTimeout(overallTimeoutId)
        clearInterval(heartbeatTimer)
      }

      // Save immediately when waiting for user input (askUser/compileDocument)
      // so the next request can restore the session. The periodic save inside
      // the step loop may not have fired (it runs every 3 steps), and the
      // subsequent generateAiSessionSummary call can introduce unnecessary latency.
      if (session.status === "waiting") {
        session.updatedAt = Date.now()
        await saveSession(env.DB, userId, session, logger).catch(() => {})
      }

      if (didReserve) {
        await settleBudget(env, userPlan, userId, 50_000, totalTokensUsed)
        const status = await getBudgetStatus(env, userId, userPlan)
        send({
          type: "model_info",
          model: modelName,
          budget_remaining: status.userRemaining,
        }).catch(() => {})
      }

      logger.info("[AGENT FINISHED]", {
        totalTokens: totalTokensUsed,
        steps: loopStep,
        model: modelName,
        complexity: taskComplexity,
        status: session.status,
        blockCount: (session.blocks ?? []).length,
      })

      const hasChanges = JSON.stringify(session.blocks) !== initialBlocks ||
                         session.title !== initialTitle ||
                         JSON.stringify(session.pdfOptions) !== initialPdfOptions

      // Once done (or aborted), update session messages
      if (session.status !== "waiting" && session.status !== "complete") {
        if (!hasChanges) {
          logger.info("Agent turn completed with no document changes. Setting session status to waiting.")
          session.status = "waiting"
        } else {
          logger.info("Agent made changes but hit step limit. Setting waiting for user nudge.")
          session.status = "waiting"
          session.messages.push({
            role: "user",
            content: "SYSTEM: You were interrupted by a processing limit while working on this document. Progress has been saved. Continue working where you left off and complete the user's request when they respond."
          })
          await send({
            type: "question",
            question: "I hit a processing limit while working on your document. All progress is saved — just tell me to continue and I'll finish up.",
            sessionId: session.id,
          }).catch(() => {})
        }
      }

      if (session.status === "complete") {
        session.title = await generateAiSessionSummary(env, userKeys, session)
      }
      session.updatedAt = Date.now()
      await saveSession(env.DB, userId, session, logger)
      if (session.status === "complete") {
        await pruneSessions(env.DB, userId, userPlan)
      }

      if (!writer.locked) {
        await writer.close().catch(() => {});
      }

      success = true
    } catch (err: any) {
      logger.error("runAgentLoop inner error", { attempt, error: err.stack || err.message || String(err) })
      if (err.message === "Stream closed") {
        return; // If stream was intentionally closed, just exit
      }

      if (err.message === "MODEL_RATE_LIMITED" || err.message === "MODEL_UNAVAILABLE") {
        throw err
      }

      if (isRateLimitError(err)) {
        const delay = extractRetryAfter(err)
        if (delay) lastRateLimitRetryAfter = delay
        keyIndex++
        const activeKeys = useOpenAI ? envOpenAIKeys : envGeminiKeys
        if (keyIndex < activeKeys.length) {
          logger.info(`${useOpenAI ? "OpenAI" : "Gemini"} key rate limited, rotating to next key`, { keyIndex })
          lastErrorMsg = err.message
          continue
        }
        if (useOpenAI && envGeminiKeys.length > 0) {
          logger.info("OpenAI provider rate limited on all keys. Falling back to Gemini.", { keyIndex })
          useOpenAI = false
          keyIndex = 0
          attempt = 0
          lastErrorMsg = err.message
          continue
        }
        modelRateLimited = true
      }

      // 503 UNAVAILABLE is model-wide, not key-specific — try next model in fallback chain
      const isUnavailable = isServiceUnavailableError(err)
      if (isUnavailable && !useOpenAI) {
        geminiModelIndex++
        if (geminiModelIndex < FREE_GEMINI_MODELS.length) {
          logger.info("Gemini model unavailable, falling back to next model", { model: FREE_GEMINI_MODELS[geminiModelIndex] })
          attempt = 0  // give the fallback model its own retry budget
          lastErrorMsg = err.message
          continue
        }
        // All models exhausted
        throw new Error("MODEL_UNAVAILABLE")
      }

      // Invalid argument errors (often from stale provider metadata in replayed
      // messages). Strip provider metadata from all session messages and retry once.
      if (isInvalidArgumentError(err)) {
        if (!triedMetadataCleanup) {
          logger.warn("Invalid argument error detected — stripping provider metadata from all messages and retrying")
          session.messages = JSON.parse(JSON.stringify(session.messages))
          session.messages = stripProviderMetadata(session.messages)
          triedMetadataCleanup = true
          attempt = 0
          lastErrorMsg = err.message
          continue
        }
        logger.error("Invalid argument error persists after metadata cleanup")
      }

      lastErrorMsg = err.message
      attempt++

      if (attempt > maxRetries) {
        if (err.message === "NO_CHANGES_MADE" || err.message === "DID_NOT_CALL_COMPLETE" || err.message.startsWith("SYSTEM ERROR:")) {
          session.status = "waiting"
          session.updatedAt = Date.now()
          await saveSession(env.DB, userId, session, logger)
          await pruneSessions(env.DB, userId, userPlan)
          if (!writer.locked) {
            await writer.close().catch(() => {});
          }
          success = true
          return
        }
        if (modelRateLimited) {
          throw new Error("MODEL_RATE_LIMITED")
        }
        if (isUnavailable) {
          throw new Error("MODEL_UNAVAILABLE")
        }
        throw err // Ultimately fail
      } else {
        logger.info("Retrying agent loop", { attempt, reason: err.message })
      }
    }
  }
}

const MAX_MESSAGE_LENGTH = 100000
const MAX_BLOCKS = 500
const MAX_MESSAGES = 150

async function saveSession(
  db: D1Database,
  userId: string,
  session: Session,
  logger: Logger,
): Promise<void> {
  try {
    const messages = JSON.stringify(session.messages)
    const blocks = JSON.stringify(session.blocks)
    const pdfOptions = JSON.stringify(session.pdfOptions)
    const blockDefaults = session.blockDefaults ? JSON.stringify(session.blockDefaults) : null
    const now = Math.floor(Date.now() / 1000)
    const draftId = session.draftId ?? null

    await db.prepare(
      `INSERT INTO chat_sessions (id, user_id, draft_id, title, messages, blocks, pdf_options, block_defaults, status, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id, id) DO UPDATE SET
         draft_id = COALESCE(excluded.draft_id, chat_sessions.draft_id),
         title = excluded.title,
         messages = excluded.messages,
         blocks = excluded.blocks,
         pdf_options = excluded.pdf_options,
         block_defaults = excluded.block_defaults,
         status = excluded.status,
         updated_at = excluded.updated_at`
    ).bind(
      session.id, userId, draftId, session.title,
      messages, blocks, pdfOptions, blockDefaults, session.status, now
    ).run()
  } catch (err) {
    logger.error("Failed to save session", { sessionId: session.id, error: err instanceof Error ? err.message : String(err) })
  }
}

async function pruneSessions(db: D1Database, userId: string, userPlan: string): Promise<void> {
  const maxSessions = userPlan === "premium" ? Infinity : userPlan === "free" ? 30 : 10
  if (maxSessions === Infinity) return

  const rows = await db.prepare(
    "SELECT id FROM chat_sessions WHERE user_id = ? ORDER BY updated_at DESC"
  ).bind(userId).all<any>()

  if (rows.results.length <= maxSessions) return

  const toDelete = rows.results.slice(maxSessions).map(r => r.id)
  if (toDelete.length > 0) {
    const placeholders = toDelete.map(() => "?").join(",")
    await db.prepare(
      `DELETE FROM chat_sessions WHERE user_id = ? AND id IN (${placeholders})`
    ).bind(userId, ...toDelete).run()
  }
}
