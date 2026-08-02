// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import {
  stripImagesFromText,
  sanitizeMessages,
  compactPastSetBlocks,
  extractCleanTitle,
  generateAccomplishmentSummary,
  classifyTask,
  repairToolCallOrdering,
} from "./messages"

beforeEach(() => {
  vi.restoreAllMocks()
})

// ─── stripImagesFromText ─────────────────────────────────────────────────

describe("stripImagesFromText", () => {
  it("returns text unchanged when no base64 images", () => {
    expect(stripImagesFromText("Hello world")).toBe("Hello world")
  })

  it("strips a base64 PNG image", () => {
    const text = "Here is an image: data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAE="
    expect(stripImagesFromText(text)).toBe("Here is an image: [image base64 hidden]")
  })

  it("strips a base64 JPEG image", () => {
    const text = "data:image/jpeg;base64,/9j/4AAQSkZJRg=="
    expect(stripImagesFromText(text)).toBe("[image base64 hidden]")
  })

  it("strips multiple images", () => {
    const text = "img1: data:image/png;base64,abc and img2: data:image/jpeg;base64,def"
    expect(stripImagesFromText(text)).toBe("img1: [image base64 hidden] and img2: [image base64 hidden]")
  })

  it("returns empty string unchanged", () => {
    expect(stripImagesFromText("")).toBe("")
  })

  it("handles strings that only contain base64-like but not image prefix", () => {
    const text = "some random base64: ABCDEFGHIJKLMNOPQRSTUVWXYZ"
    expect(stripImagesFromText(text)).toBe(text)
  })

  it("handles image with complex MIME type", () => {
    const text = "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciLz4="
    expect(stripImagesFromText(text)).toBe("[image base64 hidden]")
  })

  it("strips an uploaded image URL marker line, keeping filename and OCR text", () => {
    const text = "--- From: photo.jpg ---\nSome OCR text\n--- Image: https://underleaf.xyz/api/uploads/2e049c40-e865-4856-8c07-b5e3c34ce495 ---"
    expect(stripImagesFromText(text)).toBe("--- From: photo.jpg ---\nSome OCR text\n")
  })

  it("strips blob URL image markers", () => {
    const text = "--- From: paste.png ---\n--- Image: blob:https://underleaf.xyz/abc-123 ---"
    expect(stripImagesFromText(text)).toBe("--- From: paste.png ---\n")
  })

  it("strips multiple image markers (one per attachment)", () => {
    const text = "--- From: a.png ---\nocr a\n--- Image: url-a ---\n\n--- From: b.png ---\nocr b\n--- Image: url-b ---"
    expect(stripImagesFromText(text)).toBe("--- From: a.png ---\nocr a\n\n--- From: b.png ---\nocr b\n")
  })

  it("strips image markers case-insensitively", () => {
    expect(stripImagesFromText("--- image: http://x/y.png ---")).toBe("")
  })

  it("keeps text when only a From marker is present", () => {
    const text = "--- From: report.pdf ---\nExtracted text here"
    expect(stripImagesFromText(text)).toBe(text)
  })

  it("strips image markers alongside base64 images", () => {
    const text = "--- From: x.png ---\ndata:image/png;base64,abc\n--- Image: http://x/y.png ---"
    expect(stripImagesFromText(text)).toBe("--- From: x.png ---\n[image base64 hidden]\n")
  })
})

// ─── sanitizeMessages ────────────────────────────────────────────────────

describe("sanitizeMessages", () => {
  it("handles empty array", () => {
    expect(sanitizeMessages([])).toEqual([])
  })

  it("skips null/undefined messages", () => {
    const result = sanitizeMessages([null, undefined] as any)
    expect(result).toEqual([null, undefined])
  })

  it("strips base64 from string content", () => {
    const msgs = [{ role: "user", content: "data:image/png;base64,abc" }]
    const result = sanitizeMessages(msgs)
    expect(result[0].content).toBe("[image base64 hidden]")
  })

  it("strips image marker lines from string content at the model boundary", () => {
    const msgs = [{ role: "user", content: "--- From: photo.jpg ---\nOCR text\n--- Image: https://underleaf.xyz/api/uploads/abc ---" }]
    const result = sanitizeMessages(msgs)
    expect(result[0].content).toBe("--- From: photo.jpg ---\nOCR text\n")
  })

  it("handles user messages with content array (text parts)", () => {
    const msgs = [{
      role: "user",
      content: [
        { type: "text", text: "Hello" },
        { type: "text", text: " world" },
      ],
    }]
    const result = sanitizeMessages(msgs)
    expect(result[0].content).toBe("Hello\n world")
  })

  it("handles user messages with image/file parts", () => {
    const msgs = [{
      role: "user",
      content: [
        { type: "text", text: "Check this:" },
        { type: "image", source: { data: "..." } },
        { type: "file", name: "doc.pdf" },
      ],
    }]
    const result = sanitizeMessages(msgs)
    expect(result[0].content).toBe("Check this:\n[attachment]\n[attachment]")
  })

  it("returns '[empty message]' when user array content has no recognized parts", () => {
    const msgs = [{ role: "user", content: [{ type: "unknown", data: "x" }] }]
    const result = sanitizeMessages(msgs)
    expect(result[0].content).toBe("[empty message]")
  })

  it("handles assistant messages with tool-call parts", () => {
    const msgs = [{
      role: "assistant",
      content: [
        { type: "tool-call", toolCallId: "call1", toolName: "addBlock", args: { type: "section" } },
        { type: "text", text: "Working on it..." },
      ],
    }]
    const result = sanitizeMessages(msgs)
    const content = result[0].content as any[]
    const tc = content.find((p: any) => p.type === "tool-call")
    expect(tc.toolName).toBe("addBlock")
    expect(tc.toolCallId).toBe("call1")
    expect(tc.input).toEqual({ type: "section" })
    const text = content.find((p: any) => p.type === "text")
    expect(text.text).toBe("Working on it...")
  })

  it("handles assistant tool-call with fallback field names (id/name)", () => {
    const msgs = [{
      role: "assistant",
      content: [
        { type: "tool-call", id: "call1", name: "setTitle", args: { title: "Hello" } },
      ],
    }]
    const result = sanitizeMessages(msgs)
    const part = (result[0].content as any[])[0]
    expect(part.toolCallId).toBe("call1")
    expect(part.toolName).toBe("setTitle")
    expect(part.input).toEqual({ title: "Hello" })
  })

  it("handles tool messages with tool-result parts", () => {
    const msgs = [{
      role: "tool",
      content: [
        {
          type: "tool-result",
          toolCallId: "call1",
          toolName: "addBlock",
          result: { status: "success" },
          response: { extra: "data" },
        },
      ],
    }]
    const result = sanitizeMessages(msgs)
    const part = (result[0].content as any[])[0]
    expect(part.type).toBe("tool-result")
    expect(part.output.value).toEqual({ status: "success" })
  })

  it("handles tool-result with fallback field names", () => {
    const msgs = [{
      role: "tool",
      content: [
        { type: "tool-result", id: "call2", name: "removeBlock", response: { status: "ok" } },
      ],
    }]
    const result = sanitizeMessages(msgs)
    const part = (result[0].content as any[])[0]
    expect(part.toolCallId).toBe("call2")
    expect(part.toolName).toBe("removeBlock")
  })

  it("handles reasoning parts", () => {
    const msgs = [{
      role: "assistant",
      content: [
        { type: "reasoning", text: "Thinking about this..." },
        { type: "text", text: "Done" },
      ],
    }]
    const result = sanitizeMessages(msgs)
    const content = result[0].content as any[]
    expect(content.find((p: any) => p.type === "reasoning").text).toBe("Thinking about this...")
    expect(content.find((p: any) => p.type === "text").text).toBe("Done")
  })

  it("filters out null parts in array content", () => {
    const msgs = [{
      role: "assistant",
      content: [null, { type: "text", text: "valid" }, undefined],
    }]
    const result = sanitizeMessages(msgs)
    expect((result[0].content as any[]).length).toBe(1)
  })

  it("preserves unknown part types", () => {
    const msgs = [{
      role: "assistant",
      content: [{ type: "custom_type", customField: "value" }],
    }]
    const result = sanitizeMessages(msgs)
    const part = (result[0].content as any[])[0]
    expect(part.type).toBe("custom_type")
    expect(part.customField).toBe("value")
  })

  it("returns message as-is if content is neither string nor array", () => {
    const msgs = [{ role: "user", content: 42 }]
    const result = sanitizeMessages(msgs)
    expect(result[0].content).toBe(42)
  })
})

// ─── compactPastSetBlocks ────────────────────────────────────────────────

describe("compactPastSetBlocks", () => {
  const makeMsg = (role: string, content: any) => ({ role, content })

  it("returns messages unchanged when 6 or fewer", () => {
    const msgs = [makeMsg("user", "hi")]
    expect(compactPastSetBlocks(msgs)).toBe(msgs)
  })

  it("returns messages unchanged when exactly 6 messages", () => {
    const msgs = Array.from({ length: 6 }, (_, i) => makeMsg("user", `msg${i}`))
    expect(compactPastSetBlocks(msgs)).toBe(msgs)
  })

  it("compacts when more than 6 messages", () => {
    const msgs = [
      makeMsg("user", "First message"),
      makeMsg("assistant", "response 1"),
      makeMsg("user", "second request"),
      makeMsg("assistant", "response 2"),
      makeMsg("user", "third request"),
      makeMsg("assistant", "response 3"),
      makeMsg("user", "latest request"),
    ]
    const result = compactPastSetBlocks(msgs)
    expect(result.length).toBeLessThan(msgs.length)
    expect(result[0]).toEqual(msgs[0])
    expect(result[result.length - 1]).toEqual(msgs[msgs.length - 1])
    const compactMsg = result.find((m: any) => typeof m.content === "string" && m.content.includes("SYSTEM CONTEXT COMPACTION"))
    expect(compactMsg).toBeTruthy()
  })

  it("includes user prompts in compaction summary", () => {
    const msgs = [
      makeMsg("user", "First message"),
      makeMsg("user", "Second message"),
      makeMsg("user", "Third message"),
      makeMsg("assistant", "response 1"),
      makeMsg("user", "Add a code block"),
      makeMsg("assistant", "Sure thing"),
      makeMsg("user", "latest request"),
    ]
    const result = compactPastSetBlocks(msgs)
    const compactMsg = result.find((m: any) => typeof m.content === "string" && m.content.includes("SYSTEM CONTEXT COMPACTION"))
    expect(compactMsg).toBeTruthy()
    expect(compactMsg.content).toContain("Previous requests")
  })

  it("includes tool outcomes in compaction summary", () => {
    const assistantWithTool = makeMsg("assistant", [
      { type: "tool-call", toolName: "addBlock", toolCallId: "tc1", input: { type: "section" } },
    ])
    const msgs = [
      makeMsg("user", "start"),
      assistantWithTool,
      makeMsg("tool", [
        { type: "tool-result", toolCallId: "tc1", toolName: "addBlock", output: { type: "json", value: { status: "success" } } },
      ]),
      makeMsg("user", "Add more"),
      makeMsg("assistant", "ok"),
      makeMsg("user", "another"),
      makeMsg("user", "latest"),
    ]
    const result = compactPastSetBlocks(msgs)
    const compactMsg = result.find((m: any) => m.content?.includes("SYSTEM CONTEXT COMPACTION"))
    expect(compactMsg).toBeDefined()
    expect(compactMsg.content).toContain("Previous actions taken")
    expect(compactMsg.content).toContain("Added section")
  })

  it("includes code and math block content hints when sessionBlocks provided", () => {
    const sessionBlocks = [
      { id: "b1", type: "code", data: { code: "const x = 1\nconst y = 2" } },
      { id: "b2", type: "math", data: { equation: "x^2 + y^2" } },
    ]
    const msgs = Array.from({ length: 8 }, (_, i) => makeMsg("user", `msg${i}`))
    const result = compactPastSetBlocks(msgs, sessionBlocks)
    const compactMsg = result.find((m: any) => m.content?.includes("CURRENT CODE/MATH BLOCK CONTENT"))
    expect(compactMsg.content).toContain("code block")
    expect(compactMsg.content).toContain("math block")
  })

  it("excludes SYSTEM messages from user prompts", () => {
    const msgs = [
      makeMsg("user", "start"),
      makeMsg("user", "SYSTEM: some system note"),
      makeMsg("user", "actual request"),
      makeMsg("assistant", "ok"),
      makeMsg("user", "more"),
      makeMsg("assistant", "done"),
      makeMsg("user", "latest"),
    ]
    const result = compactPastSetBlocks(msgs)
    const compactMsg = result.find((m: any) => m.content?.includes("SYSTEM CONTEXT COMPACTION"))
    expect(compactMsg.content).not.toContain("some system note")
  })

  it("truncates user prompts longer than 200 chars", () => {
    const longPrompt = "A".repeat(250)
    const msgs = [
      makeMsg("user", "first"),
      makeMsg("user", longPrompt),
      makeMsg("user", "latest"),
      makeMsg("assistant", "ok"),
      makeMsg("user", "more"),
      makeMsg("assistant", "done"),
      makeMsg("user", "last"),
    ]
    const result = compactPastSetBlocks(msgs)
    const compactMsg = result.find((m: any) => m.content?.includes("SYSTEM CONTEXT COMPACTION"))
    expect(compactMsg.content).toContain("...")
  })

  it("does not include completed or askUser in summary", () => {
    const msgs = [
      makeMsg("user", "start"),
      makeMsg("assistant", [
        { type: "tool-call", toolName: "complete", toolCallId: "tc1", input: { changesMade: ["x"] } },
      ]),
      makeMsg("user", "latest"),
    ]
    // Under 6 messages, no compaction needed
    expect(compactPastSetBlocks(msgs)).toBe(msgs)
  })

  it("includes askUser in tool outcomes", () => {
    const msgs = [
      makeMsg("user", "start"),
      makeMsg("assistant", [
        { type: "tool-call", toolName: "askUser", toolCallId: "tc1", input: { question: "What color?" } },
      ]),
      makeMsg("tool", [
        { type: "tool-result", toolCallId: "tc1", toolName: "askUser", output: { type: "json", value: { status: "answered" } } },
      ]),
      makeMsg("user", "Blue"),
      makeMsg("assistant", "Great choice"),
      makeMsg("user", "Now add header"),
      makeMsg("user", "latest"),
    ]
    const result = compactPastSetBlocks(msgs)
    const compactMsg = result.find((m: any) => m.content?.includes("SYSTEM CONTEXT COMPACTION"))
    expect(compactMsg.content).toContain("User answered question")
    expect(compactMsg.content).toContain("Asked user")
  })

  it("preserves recent messages after compaction", () => {
    const msgs = Array.from({ length: 12 }, (_, i) => makeMsg("user", `msg${i}`))
    const result = compactPastSetBlocks(msgs)
    expect(result[result.length - 1]).toEqual(msgs[msgs.length - 1])
    expect(result[result.length - 2]).toEqual(msgs[msgs.length - 2])
  })
})

// ─── extractCleanTitle ───────────────────────────────────────────────────

describe("extractCleanTitle", () => {
  it("returns 'Untitled Chat' for empty/undefined input", () => {
    expect(extractCleanTitle()).toBe("Untitled Chat")
    expect(extractCleanTitle("")).toBe("Untitled Chat")
    expect(extractCleanTitle("   ")).toBe("Untitled Chat")
  })

  it("extracts title from 'title:' prefix", () => {
    expect(extractCleanTitle("title: My Lab Report")).toBe("My Lab Report")
    expect(extractCleanTitle("Subject: Physics 101")).toBe("Physics 101")
    expect(extractCleanTitle("Report: Final Analysis")).toBe("Final Analysis")
  })

  it("strips code blocks", () => {
    const text = "Make a function\n```\nconst x = 1\n```\nthat does stuff"
    const title = extractCleanTitle(text)
    expect(title).not.toContain("```")
  })

  it("strips attachment syntax", () => {
    const text = "--- From: doc.pdf ---\nPlease review this\n--- Image: photo.png ---"
    const title = extractCleanTitle(text)
    expect(title).not.toContain("--- From:")
  })

  it("never uses an image URL marker as the title", () => {
    const title = extractCleanTitle("--- From: photo.jpg ---\nLab diagram\n--- Image: https://underleaf.xyz/api/uploads/abc ---")
    expect(title).toBe("Lab diagram")
    expect(title).not.toContain("api/uploads")
  })

  it("uses first line when <= 60 chars (after prefix strip)", () => {
    expect(extractCleanTitle("Create a lab report about photosynthesis")).toBe("Lab report about photosynthesis")
  })

  it("strips leading action prefixes", () => {
    expect(extractCleanTitle("create a website")).toBe("Website")
    expect(extractCleanTitle("write an essay on AI")).toBe("Write an essay on AI")
    expect(extractCleanTitle("add a chart for sales data")).toBe("Chart for sales data")
  })

  it("truncates long first lines to first 5 words", () => {
    const long = "please create a very long lab report about photosynthesis in plants and animals"
    const title = extractCleanTitle(long)
    const words = title.split(/\s+/)
    expect(words.length).toBeLessThanOrEqual(7)
  })

  it("strips leading document/assignment/report prefixes", () => {
    expect(extractCleanTitle("Document: Final Report")).toBe("Final Report")
    expect(extractCleanTitle("Lab report: Week 5")).toBe("Week 5")
  })

  it("rejects titles with braces/brackets on first line", () => {
    const text = "{ invalid } this has braces"
    const title = extractCleanTitle(text)
    // Should fall through to summary logic
    expect(title).toBeDefined()
  })

  it("capitalizes first letter", () => {
    expect(extractCleanTitle("hello world")).toBe("Hello world")
  })

  it("handles title: match within 50 chars", () => {
    const text = "Title: Short"
    expect(extractCleanTitle(text)).toBe("Short")
  })

  it("ignores title: match when longer than 50 chars", () => {
    const text = "title: " + "A".repeat(60)
    const title = extractCleanTitle(text)
    expect(title.length).toBeLessThan(80)
  })
})

// ─── generateAccomplishmentSummary ───────────────────────────────────────

describe("generateAccomplishmentSummary", () => {
  const makeToolCallMsg = (toolName: string, args: Record<string, any> = {}) => ({
    role: "assistant",
    content: [{ type: "tool-call", toolName, input: args }],
  })

  it("returns 'Untitled Chat' for empty session with no title", () => {
    expect(generateAccomplishmentSummary({})).toBe("Untitled Chat")
  })

  it("returns session title when no messages", () => {
    expect(generateAccomplishmentSummary({ title: "My Doc", messages: [] })).toBe("My Doc")
  })

  it("returns single action as-is", () => {
    const session = {
      messages: [makeToolCallMsg("addBlock", { type: "code" })],
    }
    expect(generateAccomplishmentSummary(session)).toBe("Added code block")
  })

  it("returns two actions joined with &", () => {
    const session = {
      messages: [
        makeToolCallMsg("addBlock", { type: "code" }),
        makeToolCallMsg("setTitle", { title: "New Title" }),
      ],
    }
    const summary = generateAccomplishmentSummary(session)
    expect(summary).toContain("Added code block")
    expect(summary).toContain("&")
  })

  it("returns 3+ actions with count", () => {
    const session = {
      messages: [
        makeToolCallMsg("addBlock", { type: "code" }),
        makeToolCallMsg("setTitle", { title: "New Title" }),
        makeToolCallMsg("addBlock", { type: "table" }),
      ],
    }
    const summary = generateAccomplishmentSummary(session)
    expect(summary).toContain("& 1 more")
  })

  it("deduplicates identical actions", () => {
    const session = {
      messages: [
        makeToolCallMsg("addBlock", { type: "code" }),
        makeToolCallMsg("addBlock", { type: "code" }),
      ],
    }
    const summary = generateAccomplishmentSummary(session)
    expect(summary).toContain("Added code block")
    expect(summary).not.toContain("Added code block, Added code block")
  })

  it("handles all tool types", () => {
    const session = {
      messages: [
        makeToolCallMsg("addBlock", { type: "barchart" }),
        makeToolCallMsg("updateBlock", { type: "toc" }),
        makeToolCallMsg("reorderBlocks", { blockIds: ["1", "2"] }),
        makeToolCallMsg("removeBlock", { blockId: "3" }),
        makeToolCallMsg("setPdfOption", { key: "pageNumbers", value: "false" }),
        makeToolCallMsg("selectTemplate", { templateId: "lab-report" }),
      ],
    }
    const summary = generateAccomplishmentSummary(session)
    expect(summary).toContain("Added bar chart")
    expect(summary).toContain("& 4 more")
  })

  it("ignores non-tool-call messages", () => {
    const session = {
      messages: [
        { role: "user", content: "hello" },
        { role: "assistant", content: "Hi there!" },
      ],
    }
    const result = generateAccomplishmentSummary(session)
    expect(result).toBe("Hello")
  })

  it("falls back to extractCleanTitle of last user message", () => {
    const session = {
      messages: [
        { role: "user", content: "create a lab report about quantum computing" },
      ],
    }
    const result = generateAccomplishmentSummary(session)
    expect(result.toLowerCase()).toContain("quantum")
  })

  it("detects patchBlockContent as 'Updated document content'", () => {
    const session = {
      messages: [makeToolCallMsg("patchBlockContent", { blockId: "1" })],
    }
    expect(generateAccomplishmentSummary(session)).toBe("Updated document content")
  })

  it("detects insertBlock with specific types", () => {
    const session = {
      messages: [makeToolCallMsg("insertBlock", { type: "cover" })],
    }
    expect(generateAccomplishmentSummary(session)).toBe("Created cover page")
  })
})

// ─── classifyTask ────────────────────────────────────────────────────────

describe("classifyTask", () => {
  it("returns 'complex' for empty message", () => {
    expect(classifyTask()).toBe("complex")
  })

  it("returns 'approval' for short approvals after askUser", () => {
    const pastMsgs = [{
      role: "assistant",
      content: [{ type: "tool-call", toolName: "askUser" }],
    }]
    expect(classifyTask("do it", 0, pastMsgs)).toBe("approval")
    expect(classifyTask("yes", 0, pastMsgs)).toBe("approval")
    expect(classifyTask("go ahead", 0, pastMsgs)).toBe("approval")
    expect(classifyTask("make changes", 0, pastMsgs)).toBe("approval")
  })

  it("returns 'complex' for approvals without askUser in history", () => {
    expect(classifyTask("do it", 0, [])).toBe("complex")
  })

  it("returns 'complex' for why questions about failures", () => {
    expect(classifyTask("why did you stop?", 0, [])).toBe("complex")
    expect(classifyTask("why is it not working?", 0, [])).toBe("complex")
    expect(classifyTask("you didn't do what I asked", 0, [])).toBe("complex")
  })

  it("returns 'simple' for greetings", () => {
    expect(classifyTask("hi", 0, [])).toBe("simple")
    expect(classifyTask("hello", 0, [])).toBe("simple")
    expect(classifyTask("good morning", 0, [])).toBe("simple")
    expect(classifyTask("hey there", 0, [])).toBe("simple")
  })

  it("returns 'simple' for general questions without action verbs", () => {
    expect(classifyTask("what is a cover block?", 0, [])).toBe("simple")
    expect(classifyTask("explain how templates work", 0, [])).toBe("simple")
    expect(classifyTask("why does the sun shine?", 0, [])).toBe("simple")
  })

  it("returns 'complex' for questions with action verbs", () => {
    expect(classifyTask("how do I add a table?", 0, [])).toBe("complex")
    expect(classifyTask("can you create a section?", 0, [])).toBe("complex")
    expect(classifyTask("how to write a math equation?", 0, [])).toBe("complex")
  })

  it("returns 'complex' for messages with action verbs", () => {
    expect(classifyTask("add a section", 0, [])).toBe("complex")
    expect(classifyTask("create a new document", 0, [])).toBe("complex")
    expect(classifyTask("update the title", 0, [])).toBe("complex")
    expect(classifyTask("remove that block", 0, [])).toBe("complex")
  })

  it("returns 'complex' for messages with attachment indicators", () => {
    expect(classifyTask("data:image/png;base64,abc", 0, [])).toBe("complex")
    expect(classifyTask("check [image description]", 0, [])).toBe("complex")
    expect(classifyTask("see attached [file]", 0, [])).toBe("complex")
  })

  it("returns 'complex' for messages longer than 80 chars", () => {
    const long = "A".repeat(81)
    expect(classifyTask(long, 0, [])).toBe("complex")
  })

  it("returns 'simple' for short greetings with thanks", () => {
    expect(classifyTask("thanks", 0, [])).toBe("simple")
    expect(classifyTask("thank you", 0, [])).toBe("simple")
  })

  it("treats 'why does' without failure words as greeting check", () => {
    expect(classifyTask("why does this work?", 0, [])).toBe("simple")
  })

  it("treats 'help' as greeting", () => {
    expect(classifyTask("help", 0, [])).toBe("simple")
  })

  it("returns 'simple' for short explanatory questions", () => {
    expect(classifyTask("what is typst?", 0, [])).toBe("simple")
  })

  it("returns 'complex' for improvement verbs", () => {
    expect(classifyTask("improve the layout", 0, [])).toBe("complex")
    expect(classifyTask("enhance the conclusion", 0, [])).toBe("complex")
    expect(classifyTask("polish this document", 0, [])).toBe("complex")
    expect(classifyTask("redo the cover page", 0, [])).toBe("complex")
    expect(classifyTask("expand the methodology section", 0, [])).toBe("complex")
  })

  it("returns 'complex' for short follow-ups after document edits", () => {
    const pastMsgs = [{
      role: "assistant",
      content: [{ type: "tool-call", toolName: "addBlock", input: { type: "section" } }],
    }]
    expect(classifyTask("more details", 0, pastMsgs)).toBe("complex")
    expect(classifyTask("shorter", 0, pastMsgs)).toBe("complex")
    expect(classifyTask("the second section", 0, pastMsgs)).toBe("complex")
  })

  it("returns 'simple' for short follow-ups without prior edits", () => {
    expect(classifyTask("more details", 0, [])).toBe("simple")
  })

  it("returns 'simple' for follow-up questions after edits", () => {
    const pastMsgs = [{
      role: "assistant",
      content: [{ type: "tool-call", toolName: "addBlock", input: { type: "section" } }],
    }]
    expect(classifyTask("what is typst?", 0, pastMsgs)).toBe("simple")
  })

  it("does not route pure greetings as complex after edits", () => {
    const pastMsgs = [{
      role: "assistant",
      content: [{ type: "tool-call", toolName: "addBlock", input: { type: "section" } }],
    }]
    expect(classifyTask("thanks", 0, pastMsgs)).toBe("simple")
  })
})

// ─── repairToolCallOrdering ──────────────────────────────────────────────

const toolCallMsg = (id: string, toolName = "addBlock") => ({
  role: "assistant",
  content: [{ type: "tool-call", toolCallId: id, toolName, input: {} }],
})

const toolResultMsg = (id: string, toolName = "addBlock") => ({
  role: "tool",
  content: [{ type: "tool-result", toolCallId: id, toolName, output: { type: "json", value: { status: "completed" } } }],
})

describe("repairToolCallOrdering", () => {
  it("leaves a valid history unchanged", () => {
    const messages = [
      { role: "user", content: "hello" },
      toolCallMsg("t1"),
      toolResultMsg("t1"),
      { role: "user", content: "more" },
      toolCallMsg("t2"),
      toolResultMsg("t2"),
    ]
    expect(repairToolCallOrdering(messages)).toEqual(messages)
  })

  it("leaves multi-tool groups unchanged when all results follow", () => {
    const messages = [toolCallMsg("t1"), toolResultMsg("t1"), toolCallMsg("t2"), toolResultMsg("t2")]
    expect(repairToolCallOrdering(messages)).toEqual(messages)
  })

  it("drops orphan tool messages without a preceding assistant", () => {
    const messages = [toolResultMsg("t1"), { role: "user", content: "hi" }]
    expect(repairToolCallOrdering(messages)).toEqual([{ role: "user", content: "hi" }])
  })

  it("drops a trailing dangling assistant tool-call message", () => {
    const messages = [{ role: "user", content: "hi" }, toolCallMsg("t1")]
    expect(repairToolCallOrdering(messages)).toEqual([{ role: "user", content: "hi" }])
  })

  it("drops a dangling assistant tool-call message mid-history", () => {
    const messages = [
      { role: "user", content: "hi" },
      toolCallMsg("t1"),
      { role: "user", content: "nevermind" },
    ]
    expect(repairToolCallOrdering(messages)).toEqual([
      { role: "user", content: "hi" },
      { role: "user", content: "nevermind" },
    ])
  })

  it("drops a partial group (unanswered tool_calls) with its results", () => {
    const messages = [
      {
        role: "assistant",
        content: [
          { type: "tool-call", toolCallId: "t1", toolName: "addBlock", input: {} },
          { type: "tool-call", toolCallId: "t2", toolName: "removeBlock", input: {} },
        ],
      },
      toolResultMsg("t1"),
    ]
    expect(repairToolCallOrdering(messages)).toEqual([])
  })

  it("keeps only the parts of a tool message that answer a pending call", () => {
    const messages = [
      toolCallMsg("t1"),
      {
        role: "tool",
        content: [
          { type: "tool-result", toolCallId: "t1", toolName: "addBlock", output: { type: "json", value: { status: "completed" } } },
          { type: "tool-result", toolCallId: "orphan", toolName: "removeBlock", output: { type: "json", value: { status: "completed" } } },
        ],
      },
    ]
    const repaired = repairToolCallOrdering(messages)
    expect(repaired.length).toBe(2)
    expect((repaired[1].content as any[]).map(p => p.toolCallId)).toEqual(["t1"])
  })

  it("drops tool-call parts without an id and their results", () => {
    const messages = [
      { role: "assistant", content: [{ type: "tool-call", toolCallId: "", toolName: "askUser", input: {} }] },
      toolResultMsg(""),
    ]
    expect(repairToolCallOrdering(messages)).toEqual([])
  })

  it("keeps an assistant message when only the unmatchable call is dropped", () => {
    const messages = [
      {
        role: "assistant",
        content: [
          { type: "tool-call", toolCallId: "", toolName: "askUser", input: {} },
          { type: "text", text: "hello" },
        ],
      },
    ]
    expect(repairToolCallOrdering(messages)).toEqual([
      { role: "assistant", content: [{ type: "text", text: "hello" }] },
    ])
  })

  it("consumes duplicate tool-call ids by count", () => {
    const messages = [
      {
        role: "assistant",
        content: [
          { type: "tool-call", toolCallId: "t1", toolName: "addBlock", input: {} },
          { type: "tool-call", toolCallId: "t1", toolName: "removeBlock", input: {} },
        ],
      },
      toolResultMsg("t1"),
      toolResultMsg("t1"),
    ]
    expect(repairToolCallOrdering(messages)).toEqual(messages)
  })

  it("preserves reasoning parts on kept assistant messages", () => {
    const messages = [
      {
        role: "assistant",
        content: [
          { type: "reasoning", text: "thinking..." },
          { type: "tool-call", toolCallId: "t1", toolName: "addBlock", input: {} },
        ],
      },
      toolResultMsg("t1"),
    ]
    expect(repairToolCallOrdering(messages)).toEqual(messages)
  })

  it("does not mutate the input array", () => {
    const messages = [
      { role: "user", content: "hi" },
      toolCallMsg("t1"),
      toolResultMsg("t1"),
    ]
    const snapshot = JSON.stringify(messages)
    repairToolCallOrdering(messages)
    expect(JSON.stringify(messages)).toBe(snapshot)
  })

  it("is idempotent", () => {
    const messages = [
      { role: "user", content: "hi" },
      toolCallMsg("t1"),
      { role: "user", content: "nevermind" },
      toolResultMsg("t1"),
    ]
    const once = repairToolCallOrdering(messages)
    expect(once).toEqual([{ role: "user", content: "hi" }, { role: "user", content: "nevermind" }])
    expect(repairToolCallOrdering(once)).toEqual(once)
  })
})
