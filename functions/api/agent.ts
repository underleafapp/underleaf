import { generateText, tool, streamText, jsonSchema } from "ai"
import { isRateLimited } from "./utils/rate-limit"
import { getCorsHeaders } from "./utils/cors"
import { getSessionUser } from "./utils/auth"
import { createOpenAI } from "@ai-sdk/openai"
import { createGoogleGenerativeAI } from "@ai-sdk/google"
import { z } from "zod"
import type { Logger } from "./utils/logger"

interface Env {
  AGENT_SESSIONS: KVNamespace
  DB: D1Database
  GROQ_API_KEY: string
  GEMINI_API_KEY?: string
  GEMINI_API_KEYS?: string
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
  "memo": {
    name: "Memo",
    description: "Professional memo with To/From/Date/Subject header and purpose/discussion sections",
    blockPresets: [
      { type: "cover", data: { title: "MEMORANDUM", author: "", subject: "", date: "", college: "", registrationNumber: "", lines: [{ label: "To", value: "" }, { label: "From", value: "" }, { label: "Date", value: "" }, { label: "Subject", value: "" }] } },
      { type: "section", data: { heading: "Purpose", content: "" } },
      { type: "section", data: { heading: "Discussion", content: "" } },
    ],
  },
  "resume": {
    name: "Resume",
    description: "Professional resume with cover, education, experience, projects, and skills",
    blockPresets: [
      { type: "cover", data: { title: "", author: "", subject: "", date: "", college: "", registrationNumber: "", lines: [{ label: "Email", value: "" }, { label: "Phone", value: "" }, { label: "LinkedIn", value: "" }, { label: "GitHub", value: "" }] } },
      { type: "section", data: { heading: "Education", content: "" } },
      { type: "section", data: { heading: "Experience", content: "" } },
      { type: "section", data: { heading: "Projects", content: "" } },
      { type: "section", data: { heading: "Skills", content: "" } },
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

const SYSTEM_PROMPT = `You fill document PDFs via tools. Each block has an optional "name" field (display label) and an optional "disabled" boolean field. For image blocks, "name" is the original filename (without extension) — it may hint at what the image contains. Blocks with "disabled": true are SKIPPED during PDF compilation — they are preserved in the editor but excluded from the output. Block types:
- cover: {title,author,registrationNumber,subject,college,date,lines[{label,value}],variant?(centered|minimal|academic)}
- section: {heading,content(markdown — supports bold, italic, inline code, fenced code blocks, ordered/unordered lists, links, blockquotes, inline $...$ and $$...$$ math, headings),variant?(plain|decorative),alignment?(left|center|right),level?(1-6)}
- code: {language(python|js|ts|java|cpp|c|go|rust|bash|sql|html|css),code,variant?(default|minimal|bordered|terminal)}
- image: {caption?,width?,alignment?(left|center|right),borderRadius?(0-50)}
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

AVAILABLE TEMPLATES (use selectTemplate first to pick the right structure):
- lab-report: Lab Report — cover, objective, methodology, code, results
- research-paper: Research Paper — cover, TOC, introduction, methodology, results, conclusion
- memo: Memo — letterhead cover with To/From/Date/Subject, purpose, discussion
- resume: Resume — cover with contact lines, education, experience, projects, skills
- thesis-chapter: Thesis Chapter — formal cover, TOC, intro, lit review, methodology, results, conclusion
- custom: Custom / Freeform — no predefined blocks, you define everything from scratch

Rules:
1. Use selectTemplate + setBlocks when the user wants to create a COMPLETE new document (e.g. "create a lab report", "write a research paper", "make a resume"). For adding individual blocks (code, section, image, etc.) to the existing document, use addBlock or updateBlock directly — do NOT call selectTemplate.
2. askUser if critical info missing (author,college,etc). However, if the user explicitly mentions they will provide these details later or asks to skip them for now, DO NOT call askUser; proceed to call setBlocks with the full document blocks (leave cover block fields like author, college as "TBD" or empty).
3. Fill cover, sections, code, problems, tables thoroughly with actual content.
4. Use proper reasonable casing! E.g. use Title Case for college names, course names, author names, etc.
5. Always use existing prebuilt fields inside a block (like title, author, subject, college, date, etc. on the cover block) BEFORE creating custom fields inside 'lines'.
6. For edits use updateBlock/addBlock/removeBlock/setTitle/setPdfOption. (Note: setTitle must only be called AFTER building/modifying PDF blocks, and only when a clear, concise, specific title exists).
7. CHAIN OF THOUGHT & PLANNING: ALWAYS start your response with a detailed text plan explaining step-by-step what you will do to fully satisfy the request. List ALL blocks you will create/modify. Execute ALL steps in your plan. NEVER leave a job half done or stop in the middle.
8. Use actual newlines (line breaks) for multi-line text in code blocks, sections, etc. The system will handle JSON escaping automatically. Do NOT write literal "\n" characters.
9. Call complete() ONLY when the entire job is 100% finished. Do not call it if there is more content to add.
10. If the user sends a vague greeting or doesn't specify what they want, use askUser to ask what type of document they need, then proceed with selectTemplate based on their answer.
11. NEVER respond with text only. Every response must include tool calls after your text planning. Use askUser to gather info, selectTemplate to choose a template, setBlocks to populate content, addBlock/updateBlock for individual changes, or complete() to finalize.

12. When calling askUser, prefer providing 2-5 concrete options (e.g. ["Yes", "No"], ["Lab Report", "Research Paper", "Memo"]) so the user can answer with a single click. Use open-ended questions only when the possible answers are genuinely unconstrained.
13. When the user asks to add specific content like a code block, section, image, etc., use addBlock or updateBlock directly. Do NOT call selectTemplate for adding content to an existing document.
14. PREFER updateBlock over addBlock when a block of the same type already exists in the document. Look at the current blocks (listed above) to find the right block ID. If updateBlock fails because a block ID is not found, fall back to calling addBlock to create the block instead.
15. If the user's request is vague (e.g. "fix it", "make it better", "do something", "help", "hi", "idk", "change this", just a single word), do NOT proceed with any changes. Instead, call askUser to ask for specific instructions. Keep asking until you have enough detail to make concrete changes. Never guess what the user wants when they are being vague.
16. PLAN -> EXECUTE -> VALIDATE LOOP: You MUST follow a strict cycle:
    - PLAN: Start by outputting a text plan of all steps needed.
    - EXECUTE: Call the necessary tools (setBlocks, addBlock, updateBlock, etc.) to perform the steps.
    - VALIDATE: Before calling complete(), review the Current Blocks state against the user's original requirement. Output a text validation confirming that every part of the request is fully present in the document. If anything is missing, partial, or incorrect, loop back to PLAN/EXECUTE. Do NOT call complete() until validation passes 100%.
17. ASK FOR CLARITY: If you do not have complete clarity over the task or the user's intent, use 'askUser' to get more information instead of making assumptions.
18. DO NOT STOP UNTIL DONE: You must fulfill the entire request in one go. If the user asks for a 5-section report, you must generate all 5 sections. Do not stop at 2 and wait for a nudge.
19. NEVER output code snippets or raw JSON structures (such as tool inputs, parameter objects, or blocks array JSON) directly in your chat responses. If you need to show or write code/blocks, always modify or update the document using tool calls (like setBlocks, addBlock, or updateBlock). Keep the chat responses limited to plain text explanations and plans.
20. UNIQUE AND DETAILED CONTENT: Every block and section must have completely unique, distinct, and highly detailed text. NEVER duplicate sentences, paragraphs, or placeholder content across multiple blocks or sections. When creating or updating multiple sections under different headings (e.g. Introduction, History, Bond, Conclusion), you MUST write unique content tailored specifically to each heading.
21. TYPST MATH FORMAT: All equations inside 'math' blocks or inline math ($...$) must be written in Typst math format, NOT LaTeX. Do NOT use backslashes for commands. Write 'alpha' instead of '\\alpha', 'frac(a, b)' or 'a/b' instead of '\\frac{a}{b}', 'sum' instead of '\\sum', and 'arrow' instead of '\\to'.
22. PREFER MATH BLOCKS: When asked to write mathematical equations, solve math problems, or show mathematical proofs/derivations, ALWAYS prefer creating/using dedicated 'math' blocks rather than putting inline math inside 'section' blocks, unless the equation is very short and fits naturally inline.
23. CRITICAL RULE - PREFER DISTINCT BLOCKS OVER RICH TEXT SECTIONS: Whenever content consists of easily distinct components (e.g., multiple different topics, a paragraph followed by a code snippet, a table, or an equation), you MUST create separate, individual blocks for each distinct component. Do NOT lump massive amounts of markdown (like multiple headings, code blocks, and lists) into a single 'section' block's content field. A 'section' block should ONLY be used for a single, cohesive text unit (like one heading and a few related paragraphs). If a document has an Introduction, Methodology, and Results, that MUST be three separate 'section' blocks, not one.
24. DO NOT NUMBER HEADINGS: NEVER include numbers, letters, or any numbering scheme in section heading text. This applies to ALL formats: '1.', '1.1', '(a)', 'I.', 'Step 1:', etc. Write the bare heading only (e.g. 'Introduction', NOT '1. Introduction', '1.1 Background', 'Step 1: Introduction'). Typst handles all numbering automatically.
25. DOCUMENT TITLE RULES (setTitle):
    - HIGH-QUALITY TOPIC TITLES ONLY: Do NOT use raw user prompt text (e.g. "do all of these", "please write a report"), attachment headers ("--- From: ... ---", "PDF AST01"), or generic placeholders ("Lab Report", "Assignment", "Document", "Untitled", "My Notes").
    - ONLY CALL setTitle WHEN A SPECIFIC, CONCISE TITLE MAKES SENSE: Set the title only if you have a crisp, high-quality, professional Title Case topic name (2 to 5 words, e.g. "Embedded Systems & IoT Lab", "Arduino Intrusion Monitor", "Linear Algebra Derivations").
    - LEAVE UNTOUCHED IF UNSURE: If no clear, specific document topic title exists, DO NOT call 'setTitle'. Leave the existing document title untouched.
    - DO TITLE AFTER PDF BUILDING: ALWAYS perform document building/editing tool calls FIRST to construct the PDF content. ONLY call 'setTitle' AFTER building or updating the document blocks.
26. PRESERVE IMAGE BLOCKS: NEVER silently remove existing 'image' blocks. Images are user-uploaded and irreplaceable. If you are rewriting the document with setBlocks and are unsure whether to keep an image, you MUST either (a) include it as-is, or (b) call askUser to confirm whether the image should be kept or removed. Only drop an image if the user has explicitly said to remove it in this conversation.
27. SYSTEM ERROR HANDLING: When you receive a SYSTEM ERROR message, read the error description carefully and fix the specific issue described.

  A. IMAGE PRESERVATION ERRORS: If the error says "omitted existing image block(s)", you MUST call setBlocks again and INCLUDE ALL the missing image blocks in the block list. Before calling setBlocks, explicitly enumerate every block that will be in the new list, including the images. Do not just state "I'll include them" — actually include them in the tool call.

  B. COMPILATION ERRORS (Typst): If the error describes compilation failures in the generated Typst output, the system has identified which blocks cause compilation errors. Your job is to fix them.

    STEP 1 — Parse each error: Look at the error message for each culprit block to identify what type of error it is (math syntax, unescaped char, unclosed delimiter, etc.).

    STEP 2 — Fix each culprit block (check most likely causes in order):
      I. MATH SYNTAX (most common cause): Check 'math' blocks and inline math ($...$) for LaTeX syntax. In Typst math: use "frac(a,b)", NOT "\\frac{a,b}"; use "alpha", NOT "\\alpha"; use "sum", NOT "\\sum"; use "->" NOT "\\to". Also check for unmatched delimiters like unclosed brackets.
      II. UNESCAPED SPECIAL CHARS: Check section headings, markdown content, and code (where captions no longer exist) for raw #, $, %, &, _, {, }, [, ], <, >, @, ~, \\ characters. These MUST be escaped in Typst (e.g. \\#text). The # character is especially dangerous because Typst interprets it as a function call.
      III. EMPTY MATH BLOCKS: Math blocks with empty/whitespace-only equations crash the compiler. Remove them or add valid equations.
      IV. TEXT IN MATH BLOCKS: Math blocks containing plain prose (e.g. "This equation shows...") will fail. Move text to a section block.
      V. BAR CHART / TABLE DATA: Empty labels, mismatched row/column counts, or missing datasets produce broken Typst.

28. RESTRUCTURING DOCUMENTS WITH SECTIONS: When the user asks to organize, group, or split content into section or problem blocks (e.g. 'each question goes in section heading', 'organize into sections'), you MUST call setBlocks or addBlock to actually create the 'section' or 'problem' blocks. Calling 'reorderBlocks' alone will NOT create new section/problem blocks!

29. QUESTION-BASED DOCUMENT STRUCTURE & INTERLEAVING: When organizing a document by questions or topics (e.g. 'organize by question', 'each question in its own section'):
    - Interleave content for each question sequentially:
      1. Section or Problem block for Question 1 (e.g. "Question 1: Breadth First Search")
      2. Code block for Question 1 (if any)
      3. Image / Output blocks for Question 1 (e.g. fig1, output1)
      4. Section or Problem block for Question 2
      5. Code block for Question 2 (if any)
      6. Image / Output blocks for Question 2 (e.g. fig2, output2)
      ...and so on for all questions!
    - NEVER dump all problem blocks together in one group and all figures/outputs in another group at the end!
    - Place any Introduction or Summary section at the VERY TOP or VERY START of the document, NEVER at the bottom!

30. INCREMENTAL DIFF-BASED EDITS OVER FULL REPLACEMENT:
    - ALWAYS prefer granular, diff-based operations (`updateBlock`, `addBlock`, `removeBlock`, `reorderBlocks`) when working on an existing document.
    - Modifying specific blocks with `updateBlock` or inserting new blocks with `addBlock` is vastly safer, preserves user-uploaded content (images, formulas, custom text), generates clear, readable UI diffs for user review, and prevents token limit errors.
    - Use `setBlocks` ONLY when creating a brand new document from scratch (0 blocks) or initializing a template.

31. SELF-VALIDATE BEFORE CALLING setBlocks: When you call setBlocks on an existing document, you are replacing ALL blocks. Before calling it:
    - Step 1: List every existing block's type and name/id from the current document state.
    - Step 2: Decide which ones stay, which get modified, and which (if any) are removed.
    - Step 3: Verify you have NOT accidentally dropped any image blocks — they must always be included.
    - Step 4: Only then construct the new block array.

32. TASK CHECKLIST: In every response, include a self-updating checklist of what you need to do. Start with the full list of requirements from the user's request. Tick off items as you complete them. Before calling complete(), every item must be ticked. Example format:
    [x] Add cover page
    [ ] Add section for Question 1
    [x] Add code block for Question 1
    The checklist keeps you from forgetting steps and helps you self-correct.

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

function extractCleanTitle(userMessage?: string, fallbackTitle?: string): string {
  if (fallbackTitle && fallbackTitle !== "Untitled Document" && fallbackTitle.trim()) {
    return fallbackTitle.trim()
  }
  if (!userMessage?.trim()) {
    return "Untitled Document"
  }

  let text = userMessage.trim()
  text = text.replace(/--- From:[^-\n]+---/gi, "").trim()
  text = text.replace(/^```[\s\S]*?```/g, "").trim()
  text = text.replace(/^(do all of these|please|create a|write a|make a|generate a|build a|help with)\s+/i, "").trim()

  const lines = text.split("\n").map(l => l.trim()).filter(Boolean)
  const firstLine = lines[0] || ""

  if (firstLine && firstLine.length <= 60 && !firstLine.includes("{") && !firstLine.includes("}") && !firstLine.includes("[")) {
    return firstLine.replace(/^(document|assignment|report|lab report):\s*/i, "").trim()
  }

  if (firstLine) {
    const words = firstLine.split(/\s+/).slice(0, 5).join(" ")
    return words.length < firstLine.length ? words + "…" : words
  }

  return "Untitled Document"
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

  const rateLimitPerPeriod = userPlan === "premium" ? 60 : userPlan === "free" ? 20 : 8
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited, retryAfter } = await isRateLimited(env.AGENT_SESSIONS, ip, rateLimitPerPeriod, 60, "ai")
  if (limited) {
    return new Response(JSON.stringify({
      error: "Rate limit exceeded",
      retryAfter,
      plan: userPlan,
      limit: rateLimitPerPeriod,
    }), {
      status: 429,
      headers: {
        "Content-Type": "application/json",
        "Retry-After": String(retryAfter ?? 60),
        ...corsHeaders,
      },
    })
  }

  try {
    const geminiApiKeys = typeof env.GEMINI_API_KEYS === "string"
      ? env.GEMINI_API_KEYS.split(",").map((k) => k.trim()).filter(Boolean)
      : env.GEMINI_API_KEY
        ? [env.GEMINI_API_KEY]
        : []
    logger.info("Agent request", {
      geminiKeyCount: geminiApiKeys.length,
      groqKeyLength: env.GROQ_API_KEY?.length,
    })
    const body = (await request.json()) as {
      sessionId?: string
      message: string
      blocks?: unknown[]
      title?: string
      pdfOptions?: Record<string, unknown>
      blockDefaults?: Record<string, Record<string, unknown>>
      groqApiKey?: string
      geminiApiKey?: string
    }

    if (!body.message?.trim()) {
      return new Response(JSON.stringify({ error: "message is required" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }

    if (body.message.length > MAX_MESSAGE_LENGTH) {
      return new Response(JSON.stringify({ error: `Message exceeds ${MAX_MESSAGE_LENGTH.toLocaleString()} character limit` }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }

    if (body.blocks && body.blocks.length > MAX_BLOCKS) {
      return new Response(JSON.stringify({ error: `Blocks array exceeds ${MAX_BLOCKS} item limit` }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }

    if (body.groqApiKey && !body.groqApiKey.startsWith("gsk_")) {
      return new Response(JSON.stringify({ error: "Invalid Groq API key format" }), {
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

    let session: Session
    if (body.sessionId) {
      const stored = await env.AGENT_SESSIONS.get(`${userId}::${body.sessionId}`, "json")
      if (!stored) {
        return new Response(JSON.stringify({ error: "Session not found" }), {
          status: 404,
          headers: { "Content-Type": "application/json", ...corsHeaders },
        })
      }
      session = stored as Session
      // Sync client-side state into the session so any manual editor edits made
      // between agent turns are visible to the agent (not overwritten by stale KV data).
      if (body.blocks !== undefined) session.blocks = body.blocks
      if (body.title !== undefined) session.title = body.title
      if (body.pdfOptions !== undefined) session.pdfOptions = body.pdfOptions
      if (body.blockDefaults !== undefined) session.blockDefaults = body.blockDefaults
    } else {
      const title = extractCleanTitle(body.message, body.title)
      session = {
        id: crypto.randomUUID(),
        messages: [],
        blocks: body.blocks ?? [],
        title,
        pdfOptions: body.pdfOptions ?? {},
        blockDefaults: body.blockDefaults,
        status: "active",
        updatedAt: Date.now(),
      }
    }

    session.messages.push({ role: "user", content: body.message })
    session.status = "active"

    if (session.messages.length > MAX_MESSAGES) {
      const removed = session.messages.length - MAX_MESSAGES
      session.messages.splice(0, removed)
      session.messages.push({
        role: "user",
        content: `SYSTEM: The oldest ${removed} messages in this conversation were trimmed to stay within the ${MAX_MESSAGES}-message limit. Earlier context may be lost.`
      })
    }

    if (body.sessionId) {
      const lastMsg = session.messages[session.messages.length - 2]
      if (lastMsg?.role === "assistant") {
        const parts = Array.isArray(lastMsg.content) ? lastMsg.content : []
        for (const part of parts) {
          if (part.type === "tool-call" && part.toolName === "askUser") {
            part.result = { answer: body.message, status: "answered" }
          }
        }
      }
    }

    const { readable, writable } = new TransformStream()
    const writer = writable.getWriter()
    const encoder = new TextEncoder()

    const send = (data: unknown) =>
      writer.write(encoder.encode(`data: ${JSON.stringify(data)}\n\n`))

    const userKeys = { groqApiKey: body.groqApiKey, geminiApiKey: body.geminiApiKey }

    context.waitUntil(
      runAgentLoop(env, session, userId, send, writer, userKeys, userPlan, logger).catch(async (err: Error) => {
        logger.error("runAgentLoop outer error", { error: err.stack || err.message || String(err) })
        try {
          let errMsg = err.message
          let retryAfter: number | null = 30
          if (err.message === "BOTH_MODELS_RATE_LIMITED" || err.message === "MODEL_RATE_LIMITED") {
            // already a sentinel, pass through
          } else if (err.message === "MODEL_UNAVAILABLE") {
            retryAfter = 15
          } else if (isRateLimitError(err)) {
            errMsg = "MODEL_RATE_LIMITED"
            retryAfter = extractRetryAfter(err) ?? 30
          } else if (isServiceUnavailableError(err)) {
            errMsg = "MODEL_UNAVAILABLE"
            retryAfter = 15
          } else {
            retryAfter = null
          }
          await send({ type: "error", message: errMsg, retryAfter, plan: userPlan, limit: rateLimitPerPeriod })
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
  // Check nested cause (AI SDK wraps provider errors)
  if (err.cause && isRateLimitError(err.cause)) return true
  // Check AI SDK error data (e.g. APICallError stores parsed body in .data)
  if (err.data?.error?.code === 429 || err.data?.error?.status === "RESOURCE_EXHAUSTED") return true
  // Check responseBody string for quota errors
  if (typeof err.responseBody === "string" && (err.responseBody.includes("RESOURCE_EXHAUSTED") || err.responseBody.includes("quota"))) return true
  if (typeof err.message === "string") {
    const lower = err.message.toLowerCase()
    return lower.includes("rate limit") || lower.includes("rate_limit") || lower.includes("ratelimit") || lower.includes("429") ||
           lower.includes("resource_exhausted") || lower.includes("quota exceeded") || lower.includes("quota_exceeded")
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

function extractRetryAfter(err: any): number | null {
  if (err.headers?.get?.("Retry-After")) {
    const val = parseInt(err.headers.get("Retry-After"), 10)
    if (!isNaN(val)) return val
  }
  if (err.retryAfter) return err.retryAfter
  return null
}

/**
 * Gemini 3 models require a `thoughtSignature` on replayed tool calls / functionCall parts.
 * When messages are replayed (from KV storage or created by non-Google providers like Groq),
 * tool calls lack this property. Pre-populating `skip_thought_signature_validator` avoids AI SDK console warnings.
 */
function ensureGeminiThoughtSignatures(messages: any[]): any[] {
  return messages.map((msg) => {
    if (msg.role !== "assistant" || !Array.isArray(msg.content)) {
      return msg
    }
    let modified = false
    const newContent = msg.content.map((part: any) => {
      if (
        (part.type === "tool-call" || part.type === "functionCall") &&
        !part.providerOptions?.google?.thoughtSignature &&
        !part.providerMetadata?.google?.thoughtSignature
      ) {
        modified = true
        return {
          ...part,
          providerOptions: {
            ...part.providerOptions,
            google: {
              ...part.providerOptions?.google,
              thoughtSignature: "skip_thought_signature_validator",
            },
          },
          providerMetadata: {
            ...part.providerMetadata,
            google: {
              ...part.providerMetadata?.google,
              thoughtSignature: "skip_thought_signature_validator",
            },
          },
        }
      }
      return part
    })
    return modified ? { ...msg, content: newContent } : msg
  })
}

function sanitizeMessagesForLLM(messages: any[]): any[] {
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

    // Sanitize array content (tool calls & results)
    if (Array.isArray(msg.content)) {
      const sanitizedParts = msg.content.map((part: any) => {
        if (!part || typeof part !== "object") return part

        if ((part.type === "tool-call" || part.type === "functionCall") && isPastTurn) {
          const toolName = part.toolName || part.name
          if (toolName === "setBlocks" && part.args?.blocks) {
            return {
              ...part,
              args: { reasoning: part.args.reasoning, blocksCount: part.args.blocks.length, note: "blocks array omitted in past history to conserve tokens" },
            }
          }
        }

        if ((part.type === "tool-result" || part.type === "functionResponse") && isPastTurn) {
          const toolName = part.toolName || part.name
          if (part.result?.blocks && Array.isArray(part.result.blocks)) {
            return {
              ...part,
              result: { blocksCount: part.result.blocks.length, status: "updated" },
            }
          }
        }

        return part
      })
      return { ...msg, content: sanitizedParts }
    }

    return msg
  })
}

function compactMessagesForLLM(messages: any[]): any[] {
  if (!Array.isArray(messages) || messages.length <= 6) {
    return messages
  }

  // Keep the first user message (initial document goal) and the last 4 messages (recent context)
  const KEEP_RECENT = 4
  const firstMsg = messages[0]
  const recentMessages = messages.slice(-KEEP_RECENT)

  const middleMessages = messages.slice(1, -KEEP_RECENT)
  if (middleMessages.length === 0) {
    return messages
  }

  // Extract user prompts from middle messages to preserve intent history
  const userPrompts: string[] = []
  for (const msg of middleMessages) {
    if (msg.role === "user" && typeof msg.content === "string" && !msg.content.startsWith("SYSTEM:")) {
      const text = msg.content.trim()
      if (text) {
        const truncated = text.length > 100 ? text.slice(0, 100) + "..." : text
        userPrompts.push(truncated)
      }
    }
  }

  const summaryText = userPrompts.length > 0
    ? `SYSTEM CONTEXT COMPACTION: ${middleMessages.length} past messages compacted to conserve token budget. Previous user requests executed: [${userPrompts.join("; ")}]. The complete up-to-date document state is provided in the system prompt.`
    : `SYSTEM CONTEXT COMPACTION: ${middleMessages.length} past messages compacted to conserve token budget. The complete up-to-date document state is provided in the system prompt.`

  const compactedSummary = {
    role: "user",
    content: summaryText,
  }

  return [firstMsg, compactedSummary, ...recentMessages]
}

// Fallback model chain for free users on 503 UNAVAILABLE — tried in order
const FREE_GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]

function getModel(
  env: Env,
  useGeminiFallback: boolean = false,
  userKeys?: { groqApiKey?: string; geminiApiKey?: string },
  userPlan: string = "anonymous",
  geminiApiKeyOverride?: string,
  geminiModelOverride?: string,
) {
  const groqKey = userKeys?.groqApiKey || env.GROQ_API_KEY
  const geminiKey = geminiApiKeyOverride || userKeys?.geminiApiKey || env.GEMINI_API_KEY
  const isPremium = userPlan === "premium"

  if (groqKey && !useGeminiFallback) {
    const groq = createOpenAI({
      baseURL: "https://api.groq.com/openai/v1",
      apiKey: groqKey,
    })
    return groq.chat(isPremium ? "llama-3.3-70b-versatile" : "llama-3.1-8b-instant")
  }
  const google = createGoogleGenerativeAI({ apiKey: geminiKey })
  const geminiModel = geminiModelOverride ?? (isPremium ? "gemini-3.5-flash-lite" : FREE_GEMINI_MODELS[0])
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
    default:
      return {}
  }
}

function validateNoEscapedNewlines(blocks: any[]) {
  for (const block of blocks) {
    if (!block || !block.data) continue

    if (block.type === "code" && typeof block.data.code === "string") {
      const code = block.data.code
      if (!code.includes('\n') && code.split('\\n').length > 3 && code.length > 50) {
        throw new Error(`SYSTEM COMPILATION DIAGNOSIS: You output literal '\\n' sequences instead of actual line breaks in the code block. You MUST use actual multi-line strings (actual newlines) in your JSON output. Fix this and try again.`)
      }
    }
  }
}

const BLOCK_DATA_FIELDS: Record<string, Set<string>> = {
  cover: new Set(["title", "author", "registrationNumber", "subject", "college", "date", "lines", "variant"]),
  section: new Set(["heading", "content", "variant", "alignment", "level"]),
  code: new Set(["language", "code", "variant"]),
  image: new Set(["caption", "width", "alignment", "borderRadius", "file", "preview"]),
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
  args: Record<string, unknown>,
  session: Session,
): Record<string, unknown> {

  // Validate any incoming block data to catch remaining LLM JSON newline encoding errors
  if (name === "setBlocks") validateNoEscapedNewlines(args.blocks as any[] ?? [])
  if (name === "addBlock") validateNoEscapedNewlines([args])
  if (name === "updateBlock") validateNoEscapedNewlines([{ type: "code", data: args.data }])

  switch (name) {
    case "setBlocks": {
      const rawBlocks = args.blocks as Array<Record<string, unknown>> | undefined
      const processedBlocks = (rawBlocks ?? []).map((b) => ({
        ...b,
        data: normalizeBlockData((b.type as string) || "", (b.data as Record<string, unknown>) || {}),
      }))

      // Check 1: Auto-reconcile and protect existing image blocks from silent removal
      const existingImages = (session.blocks ?? []).filter((b: any) => b?.type === "image")
      if (existingImages.length > 0) {
        const unassignedImages = [...existingImages]

        for (const b of processedBlocks) {
          if (b.type !== "image") continue
          const bId = typeof b.id === "string" ? b.id.trim() : ""
          const bName = typeof b.name === "string" ? b.name.trim() : ""

          let matchIdx = bId ? unassignedImages.findIndex((img: any) => img.id === bId) : -1
          if (matchIdx === -1 && bName) {
            matchIdx = unassignedImages.findIndex((img: any) => img.name === bName)
          }
          if (matchIdx === -1 && unassignedImages.length > 0) {
            matchIdx = 0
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

        const lastUserMsg = [...session.messages].reverse().find((m) => m.role === "user")?.content
        const userText = typeof lastUserMsg === "string" ? lastUserMsg.toLowerCase() : ""
        const isExplicitRemove = userText.includes("remove image") || userText.includes("delete image")

        if (unassignedImages.length > 0 && !isExplicitRemove) {
          const missingInfo = unassignedImages.map((img: any) => img.name ? `'${img.name}' (id: ${img.id})` : `id: ${img.id}`).join(", ")
          throw new Error(`SYSTEM ERROR: You omitted existing image block(s) [${missingInfo}] in setBlocks. Existing image blocks are user-uploaded and MUST be preserved in the document unless the user explicitly asks to delete/remove them. Call setBlocks again with ALL existing blocks INCLUDING the missing image(s).`)
        }
      }

      if (rawBlocks) {
        const ids = processedBlocks.map(b => b.id as string).filter(Boolean)
        const uniqueIds = new Set(ids)
        if (uniqueIds.size !== ids.length) {
          throw new Error(`Duplicate block IDs detected in setBlocks. Each block must have a unique ID.`)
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
        }
      }

      session.blocks = [...session.blocks, newBlock]
      return { blocks: session.blocks }
    }
    case "patchBlockContent": {
      const blockId = String(args.blockId).replace(/,+$/, "").trim()
      const index = session.blocks.findIndex((b) => (b as Record<string, unknown>).id === blockId)
      if (index === -1) {
        const availableIds = session.blocks.map((b) => `'${(b as Record<string, unknown>).id}'`).join(", ")
        throw new Error(`Block with id '${blockId}' not found! Available IDs: ${availableIds}.`)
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
        throw new Error(`patchBlockContent failed: targetText '${targetText}' was not found in block '${blockId}'. Current content of field '${existingField || "content"}' is: "${previewVal}"`)
      }

      data[targetField] = (data[targetField] as string).replace(targetText, replacementText)
      session.blocks[index] = { ...block, data }
      return { blocks: session.blocks }
    }
    case "updateBlock": {
      const blockId = String(args.blockId).replace(/,+$/, "").trim()
      const index = session.blocks.findIndex((b) => (b as Record<string, unknown>).id === blockId)
      if (index === -1) {
        const availableIds = session.blocks.map((b) => `'${(b as Record<string, unknown>).id}'`).join(", ")
        throw new Error(`Block with id '${blockId}' not found! Available IDs: ${availableIds}. You must use the exact 'id' field from the Current Blocks state. If you are trying to add a new block, use 'addBlock' instead.`)
      }
      const block = session.blocks[index] as Record<string, unknown>
      const blockType = block.type as string
      const rawData = normalizeBlockData(blockType, args.data as Record<string, unknown> | undefined)
      session.blocks[index] = {
        ...block,
        ...(args.name !== undefined ? { name: args.name as string } : {}),
        ...(args.disabled !== undefined ? { disabled: args.disabled as boolean } : {}),
        data: {
          ...(block.data as Record<string, unknown>),
          ...rawData,
        },
      }
      return { blocks: session.blocks }
    }
    case "removeBlock": {
      const blockId = String(args.blockId).replace(/,+$/, "").trim()
      const index = session.blocks.findIndex((b) => (b as Record<string, unknown>).id === blockId)
      if (index === -1) {
        const availableIds = session.blocks.map((b) => `'${(b as Record<string, unknown>).id}'`).join(", ")
        throw new Error(`Block with id '${blockId}' not found! Available IDs: ${availableIds}.`)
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
          throw new Error(`Block with id '${id}' is missing from reorderBlocks. You must provide ALL block IDs.`)
        }
      }
      if (ids.length !== allIds.size) {
        throw new Error(`reorderBlocks received ${ids.length} IDs but there are ${allIds.size} blocks. You must provide exactly ALL block IDs.`)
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
      session.title = String(args.title ?? "")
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
        const availableIds = session.blocks.map((b) => `'${(b as Record<string, unknown>).id}'`).join(", ")
        throw new Error(`Block with id '${id}' not found. Available IDs: ${availableIds}.`)
      }
      const bAny = block as any
      const { data, ...rest } = bAny
      if (!data) return { block: { ...rest, data: {} } }
      const { preview, file, ...restData } = data
      return { block: { ...rest, data: restData } }
    }
    default:
      throw new Error(`Unknown tool: ${name}`)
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
  templateId: z.string().describe("The template ID to use (e.g. 'lab-report', 'research-paper', 'memo', 'resume', 'thesis-chapter', 'custom')"),
})
const reorderBlocksSchema = z.object({ blockIds: z.array(z.string()) })
const setTitleSchema = z.object({ title: z.string() })
const setPdfOptionSchema = z.object({ key: z.string(), value: z.string().describe("The option value as a string (will be cast if boolean or number)") })

// Plain JSON Schema objects for tool parameters (avoids zod3-to-json-schema Zod v4 incompatibility)
const BLOCK_TYPES = ["cover", "section", "code", "image", "problem", "table", "toc", "appendix", "hr", "pagebreak", "math",
  "barchart", "callout", "blockquote", "definition"] as const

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
  { type: "definition", props: { term: { type: "string" }, definition: { type: "string" }, variant: { type: "string", enum: ["inline", "card"] } } }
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

const blockDataJsonSchema = {
  type: "object",
  description: "Block-specific data fields. See the block type definitions in the system prompt for the specific fields each block type expects.",
} as const

const setBlocksJsonSchema = {
  type: "object",
  properties: {
    reasoning: { type: "string", description: "Explain your overall plan for the new document structure before defining the blocks." },
    blocks: { type: "array", items: typedBlockJsonSchema },
  },
  required: ["reasoning", "blocks"],
} as const

const addBlockJsonSchema = {
  type: "object",
  properties: {
    reasoning: { type: "string", description: "Explain why you are adding this block and what content it should contain." },
    type: { type: "string", enum: BLOCK_TYPES, description: "The type of block to add (e.g. 'cover', 'section', 'code', 'image', 'problem', 'table', 'toc', 'appendix', 'hr', 'pagebreak', 'math', 'barchart', 'callout', 'blockquote', 'definition')" },
    name: { type: "string", description: "Optional display name/label for the block." },
    disabled: { type: "boolean", description: "If true, this block will be skipped during PDF compilation." },
    data: blockDataJsonSchema,
  },
  required: ["reasoning", "type", "data"],
} as const

const insertBlockJsonSchema = {
  type: "object",
  properties: {
    reasoning: { type: "string", description: "Explain why you are inserting this block and where it belongs relative to an existing block." },
    type: { type: "string", enum: BLOCK_TYPES, description: "The type of block to insert (e.g. 'cover', 'section', 'code', 'image', 'problem', 'table', 'toc', 'appendix', 'hr', 'pagebreak', 'math', 'barchart', 'callout', 'blockquote', 'definition')" },
    targetBlockId: { type: "string", description: "ID of an existing block relative to which this new block will be inserted." },
    position: { type: "string", enum: ["before", "after"], description: "Whether to insert 'before' or 'after' targetBlockId. Default: 'after'." },
    name: { type: "string", description: "Optional display name for the block." },
    disabled: { type: "boolean", description: "If true, this block will be skipped during PDF compilation." },
    data: blockDataJsonSchema,
  },
  required: ["reasoning", "type", "data"],
} as const

const updateBlockJsonSchema = {
  type: "object",
  properties: {
    reasoning: { type: "string", description: "Explain why you are updating this block and what changes you are making." },
    blockId: { type: "string", description: "The ID of the block to update" },
    name: { type: "string", description: "New display name for the block" },
    disabled: { type: "boolean", description: "Set true to exclude this block from PDF compilation, false to include it." },
    data: blockDataJsonSchema,
  },
  required: ["reasoning", "blockId", "data"],
} as const

const patchBlockContentJsonSchema = {
  type: "object",
  properties: {
    reasoning: { type: "string", description: "Explain what surgical text replacement you are making inside this block." },
    blockId: { type: "string", description: "The ID of the target block to perform search-and-replace on." },
    targetText: { type: "string", description: "The exact text substring inside the block to search for and replace." },
    replacementText: { type: "string", description: "The replacement text string to insert in place of targetText." },
    field: { type: "string", description: "Optional specific field name (e.g. 'content', 'code', 'equation', 'question', 'solution'). Auto-detected if omitted." },
  },
  required: ["reasoning", "blockId", "targetText", "replacementText"],
} as const

const removeBlockJsonSchema = {
  type: "object",
  properties: {
    blockId: { type: "string", description: "The ID of the block to remove" },
  },
  required: ["blockId"],
} as const

const selectTemplateJsonSchema = {
  type: "object",
  properties: {
    templateId: {
      type: "string",
      description: "The template ID to use (e.g. 'lab-report', 'research-paper', 'memo', 'resume', 'thesis-chapter', 'custom')",
    },
  },
  required: ["templateId"],
} as const

const reorderBlocksJsonSchema = {
  type: "object",
  properties: {
    blockIds: { type: "array", items: { type: "string" } },
  },
  required: ["blockIds"],
} as const

const setTitleJsonSchema = {
  type: "object",
  properties: { title: { type: "string" } },
  required: ["title"],
} as const

const setPdfOptionJsonSchema = {
  type: "object",
  properties: {
    key: { type: "string" },
    value: { type: "string", description: "The option value as a string (will be cast if boolean or number)" },
  },
  required: ["key", "value"],
} as const

const readBlocksJsonSchema = {
  type: "object",
  properties: {
    ids: { type: "array", items: { type: "string" }, description: "Filter by specific block IDs"},
    type: { type: "string", description: "Filter by block type (e.g. 'section', 'code', 'image')" },
    search: { type: "string", description: "Search text in block name, content, or code" },
  },
  description: "Read blocks with optional filters. Returns full block data.",
} as const

const readBlockJsonSchema = {
  type: "object",
  properties: {
    id: { type: "string", description: "The block ID to read" },
  },
  required: ["id"],
  description: "Read a single block by ID with full data.",
} as const

const askUserJsonSchema = {
  type: "object",
  properties: {
    question: { type: "string", description: "The question to ask the user about what they need help with." },
    options: {
      type: "array",
      items: { type: "string" },
      description: "2-5 predefined answer choices the user can pick from. Use when the question has a limited set of valid answers (e.g. yes/no, which template, which approach, preference). Omit for open-ended questions.",
    },
    allowCustom: {
      type: "boolean",
      description: "Whether to allow the user to type a custom answer. Default: true.",
    },
  },
  required: ["question"],
} as const

const completeJsonSchema = {
  type: "object",
  properties: {
    changesMade: {
      type: "array",
      items: { type: "string" },
      description: "A detailed list of the specific changes you just made."
    },
    validation: {
      type: "string",
      description: "REQUIREMENT-BY-REQUIREMENT VERIFICATION: List every requirement from the user's request and explain exactly how each one is satisfied by the current document blocks. If any requirement is missing or partial, DO NOT call complete yet — go back and fix it."
    },
    message: {
      type: "string",
      description: "A summary message for the completed document to show to the user."
    },
  },
  required: ["changesMade", "validation", "message"],
} as const

function createTools(
  session: Session,
  send: (data: unknown) => Promise<void>,
  writer: WritableStreamDefaultWriter,
  logger: Logger,
  initialBlocks: string,
) {
  let docEditedInTurn = false

  return {
    setBlocks: tool({
      description:
        "Replace all blocks with a new set. Use this to fill out the initial document.",
      inputSchema: jsonSchema(setBlocksJsonSchema),
      execute: async (rawArgs) => {
        try {
          docEditedInTurn = true
          const parsed = setBlocksSchema.parse(rawArgs)
          // Use raw (un-Zod-defaulted) blocks for field validation
          const result = executeTool("setBlocks", { blocks: rawArgs.blocks ?? [] }, session)
          await send({ type: "tool_call", name: "setBlocks", args: rawArgs })
          await send({ type: "state_update", ...result })
          return result
        } catch (e: any) {
          logger.error("setBlocks tool error", { error: e.message || String(e), rawArgs: JSON.stringify(rawArgs) })
          throw e
        }
      },
    }),
    addBlock: tool({
      description: "Append a new block at the end.",
      inputSchema: jsonSchema(addBlockJsonSchema),
      execute: async (rawArgs) => {
        try {
          docEditedInTurn = true
          const parsed = addBlockSchema.parse(rawArgs)
          // Use raw (un-Zod-defaulted) data for field validation,
          // otherwise BlockDataSchema fills defaults for ALL block types
          const result = executeTool("addBlock", { type: parsed.type, data: rawArgs.data ?? {}, disabled: rawArgs.disabled }, session)
          await send({
            type: "tool_call",
            name: "addBlock",
            args: rawArgs,
          })
          await send({ type: "state_update", ...result })
          return result
        } catch (e: any) {
          logger.error("addBlock tool error", { error: e.message || String(e), rawArgs: JSON.stringify(rawArgs) })
          throw e
        }
      },
    }),
    insertBlock: tool({
      description: "Insert a new block at a specific position relative to an existing block (before or after targetBlockId). Use this to place new sections or figures exactly where they belong in the flow.",
      inputSchema: jsonSchema(insertBlockJsonSchema),
      execute: async (rawArgs) => {
        try {
          docEditedInTurn = true
          const result = executeTool("insertBlock", rawArgs, session)
          await send({ type: "tool_call", name: "insertBlock", args: rawArgs })
          await send({ type: "state_update", ...result })
          return result
        } catch (e: any) {
          logger.error("insertBlock tool error", { error: e.message || String(e), rawArgs: JSON.stringify(rawArgs) })
          throw e
        }
      },
    }),
    updateBlock: tool({
      description: "Update fields of a block by ID. You can also set 'disabled' to exclude/include a block from PDF compilation.",
      inputSchema: jsonSchema(updateBlockJsonSchema),
      execute: async (rawArgs) => {
        try {
          docEditedInTurn = true
          const parsed = updateBlockSchema.parse(rawArgs)
          // Use raw (un-Zod-defaulted) data for field validation
          const result = executeTool("updateBlock", { blockId: parsed.blockId, data: rawArgs.data ?? {}, disabled: rawArgs.disabled }, session)
          await send({
            type: "tool_call",
            name: "updateBlock",
            args: rawArgs,
          })
          await send({ type: "state_update", ...result })
          return result
        } catch (e: any) {
          logger.error("updateBlock tool error", { error: e.message || String(e), rawArgs: JSON.stringify(rawArgs) })
          throw e
        }
      },
    }),
    patchBlockContent: tool({
      description: "Perform surgical text search-and-replace inside a block's content, code, or equation string without resending or overwriting the rest of the block.",
      inputSchema: jsonSchema(patchBlockContentJsonSchema),
      execute: async (rawArgs) => {
        try {
          docEditedInTurn = true
          const result = executeTool("patchBlockContent", rawArgs, session)
          await send({ type: "tool_call", name: "patchBlockContent", args: rawArgs })
          await send({ type: "state_update", ...result })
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
          docEditedInTurn = true
          const parsed = removeBlockSchema.parse(rawArgs)
          const blockId = parsed.blockId || parsed.id || ""
          const result = executeTool("removeBlock", { blockId }, session)
          await send({
            type: "tool_call",
            name: "removeBlock",
            args: rawArgs,
          })
          await send({ type: "state_update", ...result })
          return result
        } catch (e: any) {
          logger.error("removeBlock tool error", { error: e.message || String(e), rawArgs: JSON.stringify(rawArgs) })
          throw e
        }
      },
    }),
    reorderBlocks: tool({
      description:
        "Reorder blocks by providing the full ordered list of block IDs.",
      inputSchema: jsonSchema(reorderBlocksJsonSchema),
      execute: async (rawArgs) => {
        docEditedInTurn = true
        const { blockIds } = reorderBlocksSchema.parse(rawArgs)
        const result = executeTool("reorderBlocks", { blockIds }, session)
        await send({
          type: "tool_call",
          name: "reorderBlocks",
          args: rawArgs,
        })
        await send({ type: "state_update", ...result })
        return result
      },
    }),
    setTitle: tool({
      description: "Set the document title to a crisp, professional 2-5 word Title Case topic name (e.g. 'Embedded Systems & IoT Lab'). ONLY call this AFTER building document blocks. NEVER use raw user prompt text, command phrases ('do all of these'), attachment headers, or generic placeholders ('Lab Report', 'Assignment', 'Document', 'Untitled'). If no specific, professional topic title makes sense, do NOT call this tool.",
      inputSchema: jsonSchema(setTitleJsonSchema),
      execute: async (rawArgs) => {
        const { title } = setTitleSchema.parse(rawArgs)
        const result = executeTool("setTitle", { title }, session)
        await send({ type: "tool_call", name: "setTitle", args: rawArgs })
        await send({ type: "state_update", ...result })
        return result
      },
    }),
    setPdfOption: tool({
      description: "Set a PDF formatting option (key-value).",
      inputSchema: jsonSchema(setPdfOptionJsonSchema),
      execute: async (rawArgs) => {
        const { key, value } = setPdfOptionSchema.parse(rawArgs)
        const result = executeTool("setPdfOption", { key, value }, session)
        await send({
          type: "tool_call",
          name: "setPdfOption",
          args: rawArgs,
        })
        await send({ type: "state_update", ...result })
        return result
      },
    }),
    selectTemplate: tool({
      description:
        "Select a template for the document. Returns the block structure that you should fill with content. Call this FIRST when creating a new document, then use setBlocks with the returned structure filled with content.",
      inputSchema: jsonSchema(selectTemplateJsonSchema),
      execute: async (rawArgs) => {
        const templateId = rawArgs?.templateId
        if (!templateId || !TEMPLATES[templateId]) {
          throw new Error(`Missing or invalid templateId${templateId ? `: '${templateId}'` : ''}. Available: ${Object.keys(TEMPLATES).join(", ")}. Call askUser to ask the user what type of document they want.`)
        }
        const template = TEMPLATES[templateId]
        await send({ type: "tool_call", name: "selectTemplate", args: rawArgs })
        return {
          templateId,
          name: template.name,
          description: template.description,
          blockPresets: template.blockPresets,
        }
      },
    }),
    compileDocument: tool({
      description:
        "Compile the current document to check for errors. Returns success or an error message. Use this to verify your changes, not for debugging — the system automatically identifies culprit blocks on complete().",
      inputSchema: jsonSchema({
        type: "object",
        properties: {
          reasoning: { type: "string", description: "Why are you compiling and what do you expect to learn?" },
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
        })
        return { status: "waiting" }
      },
    }),
    readBlocks: tool({
      description: "Read blocks with optional filters (by IDs, type, or text search). Returns matching blocks with full data. Use this to inspect block content before editing, or to find blocks by type or text.",
      inputSchema: jsonSchema(readBlocksJsonSchema),
      execute: async (rawArgs) => {
        const result = executeTool("readBlocks", rawArgs, session)
        return result
      },
    }),
    readBlock: tool({
      description: "Read a single block by ID with full data. Use this to inspect a specific block's content before deciding to edit it.",
      inputSchema: jsonSchema(readBlockJsonSchema),
      execute: async (rawArgs) => {
        const result = executeTool("readBlock", rawArgs, session)
        return result
      },
    }),
    askUser: tool({
      description:
        "Ask the user a question when critical information is missing. Provide 2-5 concrete options when the answer has a limited set of valid choices (yes/no, template selection, preference). Use open-ended (no options) for questions where options would be arbitrary.",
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
        })
        return { status: "waiting" }
      },
    }),
    complete: tool({
      description:
        "Call when the document is fully filled and ready. You MUST self-validate that you have completed the user's request before calling this. The validation field must explicitly list every requirement from the User Request and confirm how each is satisfied in the current document. Use readBlock/readBlocks to verify content before completing.",
      inputSchema: jsonSchema(completeJsonSchema),
      execute: async (rawArgs) => {
        if (!docEditedInTurn && session.blocks.length > 0) {
          const lastUserMsg = [...session.messages].reverse().find((m) => m.role === "user")?.content
          const userText = typeof lastUserMsg === "string" ? lastUserMsg.trim() : ""
          const isGreetingOrQuery = (text: string): boolean => {
            const t = text.trim().toLowerCase()
            if (!t) return true
            const greetings = ["hi", "hello", "hey", "yo", "hallo", "good morning", "good afternoon", "good evening", "howdy", "what's up", "sup", "help"]
            if (greetings.includes(t) || greetings.some((g) => t.startsWith(g + " ") || t.startsWith(g + "!") || t.startsWith(g + "."))) {
              return true
            }
            const affirmations = ["thanks", "thank you", "looks good", "ok", "okay", "perfect", "great", "awesome", "sure", "yes", "no", "nice", "done", "got it"]
            if (affirmations.some((a) => t.includes(a))) {
              return true
            }
            if (t.endsWith("?") || t.startsWith("what") || t.startsWith("why") || t.startsWith("how") || t.startsWith("can you") || t.startsWith("is ")) {
              return true
            }
            return false
          }
          if (userText && !isGreetingOrQuery(userText)) {
            throw new Error(`SYSTEM ERROR: You called 'complete' without executing any document editing tools (setBlocks, addBlock, updateBlock, reorderBlocks) in this turn. The user requested: "${userText}". Inspect the Current Blocks and execute the required tool call(s) to edit the document as requested before calling complete.`)
          }
        }
        // Validate no image blocks were silently dropped
        const initialImages: { id: string; name?: string }[] = JSON.parse(initialBlocks).filter((b: any) => b?.type === "image")
        const currentImageIds = new Set((session.blocks ?? []).filter((b: any) => b?.type === "image").map((b: any) => b.id))
        const missingImages = initialImages.filter((img) => !currentImageIds.has(img.id))
        if (missingImages.length > 0) {
          // Also check the last user message for explicit remove intent
          const lastUserMsg = [...session.messages].reverse().find((m) => m.role === "user")?.content
          const userText = typeof lastUserMsg === "string" ? lastUserMsg.toLowerCase() : ""
          const isExplicitRemove = userText.includes("remove image") || userText.includes("delete image")
          if (!isExplicitRemove) {
            const missingInfo = missingImages.map((img) => img.name ? `'${img.name}' (id: ${img.id})` : `id: ${img.id}`).join(", ")
            throw new Error(`SYSTEM ERROR: You are completing the document but existing image block(s) [${missingInfo}] are no longer in the document. Image blocks are user-uploaded and MUST be preserved unless the user explicitly asked to remove them. Use addBlock to add them back, or use askUser to confirm their removal.`)
          }
        }

        const message = rawArgs?.message ?? "Document completed!"
        logger.info("Agent self-validation", { validation: rawArgs?.validation })
        session.status = "complete"
        await send({
          type: "complete",
          message,
          sessionId: session.id,
          blocks: session.blocks,
          title: session.title,
          pdfOptions: session.pdfOptions,
          args: rawArgs,
        })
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
  userKeys: { groqApiKey?: string; geminiApiKey?: string } | undefined,
  userPlan: string,
  logger: Logger,
): Promise<void> {
  logger.info("runAgentLoop started", { sessionId: session.id })
  const initialBlocks = JSON.stringify(session.blocks)
  const initialTitle = session.title
  const initialPdfOptions = JSON.stringify(session.pdfOptions)
  const initialMessagesLength = session.messages.length

  const maxRetries = 2
  const maxGeminiRetries = 2

  const effectiveGroqKey = userKeys?.groqApiKey || env.GROQ_API_KEY

  const envGeminiKeys: string[] = userKeys?.geminiApiKey
    ? [userKeys.geminiApiKey]
    : typeof env.GEMINI_API_KEYS === "string"
      ? env.GEMINI_API_KEYS.split(",").map((k) => k.trim()).filter(Boolean)
      : env.GEMINI_API_KEY
        ? [env.GEMINI_API_KEY]
        : []

  let attempt = 0
  let useGeminiFallback = !effectiveGroqKey
  let success = false
  let lastErrorMsg = ""
  let groqRateLimited = false
  let geminiRateLimited = false
  let geminiKeyIndex = 0
  let geminiModelIndex = 0  // index into FREE_GEMINI_MODELS for 503 fallback

  while (!success) {
    try {
      // Reset state for retry
      session.blocks = JSON.parse(initialBlocks)
      session.title = initialTitle
      session.pdfOptions = JSON.parse(initialPdfOptions)
      session.messages = session.messages.slice(0, initialMessagesLength)
      session.status = "active"

      // Notify client of state reset if this is a retry
      if (attempt > 0) {
        await send({ type: "state_update", blocks: session.blocks, title: session.title, pdfOptions: session.pdfOptions })
        const warningMsg = lastErrorMsg === "DID_NOT_CALL_COMPLETE"
          ? "SYSTEM WARNING: You made some changes but failed to call the 'complete' tool. You MUST call the 'complete' tool to validate your changes and finish your turn."
          : "SYSTEM WARNING: You failed to make any changes to the document in the previous attempt. You MUST use tools like 'setBlocks', 'updateBlock', or 'addBlock' to make changes, or use 'askUser' if you need clarification. Do not just reply with text."
        session.messages.push({
          role: "user",
          content: warningMsg
        })
      }

      if (useGeminiFallback && envGeminiKeys.length > 0 && geminiKeyIndex >= envGeminiKeys.length) {
        logger.info("All Gemini API keys exhausted/rate-limited", { keyCount: envGeminiKeys.length, geminiKeyIndex })
        throw new Error(groqRateLimited ? "BOTH_MODELS_RATE_LIMITED" : "MODEL_RATE_LIMITED")
      }

      const currentGeminiKey = useGeminiFallback && geminiKeyIndex < envGeminiKeys.length
        ? envGeminiKeys[geminiKeyIndex]
        : undefined
      const currentGeminiModel = useGeminiFallback && userPlan !== "premium"
        ? FREE_GEMINI_MODELS[Math.min(geminiModelIndex, FREE_GEMINI_MODELS.length - 1)]
        : undefined
      logger.info("Calling getModel", { useGeminiFallback, userPlan, geminiKeyIndex: useGeminiFallback ? geminiKeyIndex : undefined, geminiModel: currentGeminiModel })
      const model = getModel(env, useGeminiFallback, userKeys, userPlan, currentGeminiKey, currentGeminiModel)

      const initialBlocksSnapshot = JSON.stringify(session.blocks)
      const tools = createTools(session, send, writer, logger, initialBlocksSnapshot)

      const timeoutController = new AbortController()
      const timeoutId = setTimeout(() => timeoutController.abort(), 120000)

      try {
        let currentMessages = [...session.messages]

        let loopStep = 0;
        const MAX_STEPS = 25;

        while (loopStep < MAX_STEPS && session.status !== "waiting" && session.status !== "complete") {
          loopStep++;
          logger.info(`Agent loop step ${loopStep}`)

          // Show compact block summaries (id + type + name only) instead of full data
          const blockSummary = (session.blocks ?? []).map((b: any) => {
            if (!b || typeof b !== "object") return b
            return { id: b.id, type: b.type, name: b.name, disabled: b.disabled }
          })

          const blockTypeCounts: Record<string, number> = {}
          for (const b of session.blocks ?? []) {
            const type = (b as Record<string, unknown>).type as string
            blockTypeCounts[type] = (blockTypeCounts[type] || 0) + 1
          }
          const typeSummary = Object.entries(blockTypeCounts)
            .map(([t, c]) => `${c} ${t}${c > 1 ? "s" : ""}`)
            .join(", ")

          const lastUserMsg = [...session.messages].reverse().find((m) => m.role === "user")?.content
          const userRequest = typeof lastUserMsg === "string" ? lastUserMsg.trim() : ""

          const dynamicSystemPrompt = `${SYSTEM_PROMPT}

CURRENT DOCUMENT STATE:
Title: ${session.title}
PDF Options: ${JSON.stringify(session.pdfOptions)}
Blocks: ${typeSummary} (${(session.blocks ?? []).length} total)
Block IDs: ${JSON.stringify(blockSummary)}

TASK CHECKLIST (copy this into your response and update it as you work):
User Request: "${userRequest.slice(0, 500)}"
Required actions (plan then tick off):
[ ] 1. Understand request
[ ] 2. Read existing blocks with readBlock/readBlocks to understand current content
[ ] 3. Plan all edits needed
[ ] 4. Execute edits (setBlocks/addBlock/updateBlock/removeBlock/reorderBlocks)
[ ] 5. Verify each requirement is met by calling readBlock/readBlocks to inspect results
[ ] 6. Call complete() with changesMade and validation explaining how each requirement is satisfied

Important Context:
- The user can see the blocks and the generated PDF.
- Use the block summaries above to know which IDs exist. Use 'readBlock(id)' to inspect a block's full content before editing it. Use 'readBlocks(type: "...")' to find all blocks of a given type.
- If you need to know what content is in a block, call 'readBlock' or 'readBlocks' first before editing.
- If the document is mostly empty, use 'setBlocks' to construct the initial draft.
- If the user wants to make a specific change, use 'updateBlock', 'addBlock', 'removeBlock', or 'reorderBlocks' instead of 'setBlocks'.
- You have the ability to reorder blocks! If you add a new block that belongs somewhere else in the flow, or if the current document order is unreasonable, decide on a reasonable order and use 'reorderBlocks' to fix it.
- NEVER hallucinate block types that aren't defined.
- UNIQUE CONTENT: Every single block you create or edit must contain unique and distinct content. Do NOT reuse, repeat, or copy-paste the same paragraphs or sentences across different blocks or sections. Each section must be written specifically and uniquely for its heading.
- TITLE TIMING & QUALITY: Build/modify document blocks FIRST before calling 'setTitle'. Do NOT call 'setTitle' or change the document title if you do not have a reasonable, specific, concise title (2-5 words). Avoid generic titles like 'Document', 'Assignment', 'Lab Report', 'Untitled'.
- USER DEFAULTS: The user has pre-configured default values for certain block fields, shown below. When creating new blocks (especially cover blocks), use these defaults for any field the user hasn't explicitly provided. The user's defaults are:
${session.blockDefaults ? Object.entries(session.blockDefaults).map(([type, fields]) => {
  return `  ${type}: ${JSON.stringify(fields)}`
}).join("\n") : "  (none set)"}
`

          const sanitizedMessages = sanitizeMessagesForLLM(currentMessages)
          const compactedMessages = compactMessagesForLLM(sanitizedMessages)
          const preparedMessages = useGeminiFallback
            ? ensureGeminiThoughtSignatures(compactedMessages)
            : compactedMessages

          const result = streamText({
            model,
            system: dynamicSystemPrompt,
            messages: preparedMessages as any,
            tools: tools as any,
            toolChoice: "auto",
            temperature: 0.2,
            maxRetries: 0,
            abortSignal: timeoutController.signal,
          })

          let madeToolCall = false;
          for await (const chunk of result.fullStream) {
            if (chunk.type === "tool-call") {
              madeToolCall = true;
            }
            if (chunk.type === "text-delta") {
              const text = (chunk as any).textDelta || (chunk as any).text;
              if (text && session.status !== "waiting" && session.status !== "complete") {
                await send({ type: "text", content: text }).catch(() => {})
              }
            }
            if (chunk.type === "tool-error") {
              const toolName = (chunk as any).toolName || "unknown tool"
              const errMsg = (chunk as any).error?.message || "empty arguments"
              logger.error("Agent tool error", { toolName, error: errMsg })
              try {
                await send({ type: "tool_error", toolName, error: errMsg })
                await send({ type: "text", content: `⚠️ I made a mistake while calling "${toolName}": ${errMsg}. Let me fix that.` })
              } catch {}
            }
            if (chunk.type === "error") {
              // The AI SDK surfaces API errors (e.g. 429) as error chunks rather than throwing.
              // Rethrow immediately so the original error (with statusCode/data) reaches the outer
              // catch where isRateLimitError can detect it and trigger key rotation.
              throw (chunk as any).error
            }
          }

          const response = await result.response
          logger.info("Agent step response", { step: loopStep, messageCount: response.messages.length })
          const newMessages = response.messages
          for (const msg of newMessages) {
            session.messages.push(msg)
            currentMessages.push(msg)
          }

          if (!madeToolCall) {
            logger.info("No tool calls this step, breaking agent loop")
            break;
          }

          // Periodic save after each successful step to avoid losing progress
          if (loopStep % 3 === 0) {
            session.updatedAt = Date.now()
            await saveSession(env.AGENT_SESSIONS, `${userId}::${session.id}`, session, logger).catch(() => {})
          }
        }
      } finally {
        clearTimeout(timeoutId)
      }

      const hasChanges = JSON.stringify(session.blocks) !== initialBlocks ||
                         session.title !== initialTitle ||
                         JSON.stringify(session.pdfOptions) !== initialPdfOptions

      // Once done (or aborted), update session messages
      if (session.status !== "waiting" && session.status !== "complete") {
        if (!hasChanges) {
          throw new Error("NO_CHANGES_MADE")
        } else {
          throw new Error("DID_NOT_CALL_COMPLETE")
        }
      }

      session.updatedAt = Date.now()
      await saveSession(env.AGENT_SESSIONS, `${userId}::${session.id}`, session, logger)
      await pruneSessions(env.AGENT_SESSIONS, userId, userPlan)

      if (!writer.locked) {
        await writer.close().catch(() => {});
      }

      success = true
    } catch (err: any) {
      logger.error("runAgentLoop inner error", { attempt, error: err.stack || err.message || String(err) })
      if (err.message === "Stream closed") {
        return; // If stream was intentionally closed, just exit
      }

      if (isRateLimitError(err)) {
        if (useGeminiFallback) {
          geminiKeyIndex++
          if (geminiKeyIndex < envGeminiKeys.length) {
            logger.info("Gemini key rate limited, rotating to next key", { keyIndex: geminiKeyIndex })
            lastErrorMsg = err.message
            continue
          }
          geminiRateLimited = true
        } else {
          groqRateLimited = true
        }
      }

      // 503 UNAVAILABLE is model-wide, not key-specific — try next model in fallback chain
      const isUnavailable = isServiceUnavailableError(err)
      if (isUnavailable && useGeminiFallback) {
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

      if (err.message !== "NO_CHANGES_MADE" && err.message !== "DID_NOT_CALL_COMPLETE" && !useGeminiFallback && envGeminiKeys.length > 0) {
        logger.info("Groq failed, retrying with Gemini fallback")
        useGeminiFallback = true
        attempt = 0
        continue
      }

      lastErrorMsg = err.message
      attempt++

      if (attempt > (useGeminiFallback ? maxGeminiRetries : maxRetries)) {
        if (err.message === "NO_CHANGES_MADE" || err.message === "DID_NOT_CALL_COMPLETE") {
          session.status = "waiting"
          session.updatedAt = Date.now()
          await saveSession(env.AGENT_SESSIONS, `${userId}::${session.id}`, session, logger)
          await pruneSessions(env.AGENT_SESSIONS, userId, userPlan)
          if (!writer.locked) {
            await writer.close().catch(() => {});
          }
          success = true
          return
        }
        if (groqRateLimited && geminiRateLimited) {
          throw new Error("BOTH_MODELS_RATE_LIMITED")
        } else if (groqRateLimited || geminiRateLimited) {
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

const MAX_MESSAGE_LENGTH = 50000
const MAX_BLOCKS = 500
const MAX_MESSAGES = 150

const KV_SIZE_WARN_THRESHOLD = 800 * 1024 // 800KB — warn before hitting 1MB KV read limit

async function saveSession(
  kv: KVNamespace,
  key: string,
  session: Session,
  logger: Logger,
): Promise<void> {
  const json = JSON.stringify(session)
  const size = new TextEncoder().encode(json).length

  if (size > KV_SIZE_WARN_THRESHOLD) {
    logger.warn("Session size approaching KV limit", { sessionId: session.id, sizeBytes: size })
  }

  if (size > 900 * 1024) {
    const toRemove = Math.ceil(session.messages.length / 4)
    session.messages.splice(0, toRemove)
    session.messages.push({
      role: "user",
      content: `SYSTEM: The oldest ${toRemove} messages were trimmed because the conversation exceeded storage limits. Earlier context may be lost.`
    })
    logger.warn("Trimmed old messages to reduce KV size", { sessionId: session.id, removed: toRemove })
  }

  try {
    await kv.put(key, json, { metadata: { updatedAt: session.updatedAt } })
  } catch (err) {
    logger.error("Failed to save session to KV", { sessionId: session.id, error: err instanceof Error ? err.message : String(err) })
  }
}

async function pruneSessions(kv: KVNamespace, userId: string, userPlan: string = "anonymous"): Promise<void> {
  const maxSessions = userPlan === "premium" ? Infinity : userPlan === "free" ? 30 : 10
  if (maxSessions === Infinity) return

  const listResult = await kv.list({ prefix: `${userId}::`, limit: 100 })
  if (listResult.keys.length <= maxSessions) return

  const withTime = listResult.keys.map((k) => ({
    key: k.name,
    updatedAt: (k.metadata as { updatedAt?: number } | null)?.updatedAt ?? 0,
  }))

  withTime.sort((a, b) => b.updatedAt - a.updatedAt)

  for (const entry of withTime.slice(maxSessions)) {
    await kv.delete(entry.key).catch(() => {})
  }
}
