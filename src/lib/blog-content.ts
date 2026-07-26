import type { ReactNode } from "react"

import { BlockModelDiagram, CompilePipelineDiagram, LocalFirstDiagram } from "@/components/blog-diagrams"

export type BlogContentBlock =
  | { type: "md"; content: string }
  | { type: "component"; component: () => ReactNode }

export interface BlogPostMeta {
  slug: string
  title: string
  date: string
  excerpt: string
}

export interface BlogPost extends BlogPostMeta {
  blocks: BlogContentBlock[]
}

export interface TocEntry {
  level: number
  title: string
  href: string
}

export function extractHeadings(blocks: BlogContentBlock[]): TocEntry[] {
  const headings: TocEntry[] = []
  for (const block of blocks) {
    if (block.type === "md") {
      const regex = /^(#{2,3})\s+(.+)$/gm
      let match
      while ((match = regex.exec(block.content)) !== null) {
        const level = match[1].length
        const title = match[2].trim()
        const href = title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "")
        headings.push({ level, title, href })
      }
    }
  }
  return headings
}

export const blogPosts: BlogPost[] = [
  {
    slug: "underleaf-how-it-works",
    title: "How Underleaf Works: Architecture, Design, and the Philosophy Behind It",
    date: "July 26, 2026",
    excerpt:
      "A deep dive into Underleaf's block-based document model, Typst-powered compilation pipeline, local-first architecture, AI agent, and the design principles that guide every decision.",
    blocks: [
      {
        type: "md",
        content: `Underleaf is an AI-powered document editor designed from the ground up to turn assignments into beautiful PDFs. Unlike traditional document editors that force you into either a code-first workflow (LaTeX) or a rigid WYSIWYG interface (Word, Google Docs), Underleaf takes a third path: a **block-based visual canvas** that compiles to Typst — a modern typesetting language.

This post walks through how Underleaf works under the hood and the design principles that shape it.`,
      },
      {
        type: "md",
        content: `## The Block Model

At the heart of Underleaf is the concept of a **block**. Every document is a sequence of independent, self-contained blocks. There are 14 block types, each carrying its own data, validation rules, and rendering logic. You compose a document by adding, removing, and reordering these blocks on a visual canvas.

Each block is an island — it knows how to render itself to Typst source, how to validate its own data, and how to present its editing interface. This separation makes the editor predictable, the data model easy to reason about, and the rendering pipeline embarrassingly parallel.`,
      },
      {
        type: "component",
        component: BlockModelDiagram,
      },
      {
        type: "md",
        content: `The block types fall into natural categories:

- **Structure** — cover pages, section headings, table of contents, appendix
- **Content** — rich text, code blocks, images, math equations, blockquotes, callouts
- **Academic** — definitions, problem/solution pairs, data tables
- **Utility** — horizontal rules, page breaks, charts, definitions

This categorization isn't just cosmetic — it determines how blocks interact during compilation and how the editor surfaces them in the insert menu.

### Composing with Blocks

When you drag a block into position, you're building a linear sequence that maps directly to a document outline. The editor maintains this sequence as a flat array in memory, with undo/redo (max 50 steps) and auto-save (1-second debounce) baked in.

The block model makes collaboration and AI integration straightforward: any transformation — reorder, insert, delete, edit — operates on a single block at a time. There's no complex DOM to reconcile, no conflicting cursor positions.`,
      },
      {
        type: "md",
        content: `## Why Typst?

Underleaf compiles documents to PDF using **Typst**, a modern typesetting language designed as a cleaner, faster alternative to LaTeX. We chose Typst over LaTeX for three concrete reasons.

### 1. Compilation Speed

Typst compiles orders of magnitude faster than LaTeX. For a typical academic document, compilation completes in 200-500ms in-browser via WebAssembly. LaTeX, in contrast, often takes 5-30 seconds — even on powerful servers. This speed enables Underleaf's instant preview loop: you edit, and the PDF updates in under a second.

### 2. In-Browser Execution

Typst compiles to WebAssembly, which means the entire compiler runs in your browser. No server round-trips, no queue waiting, no network dependency. We initialize the compiler lazily (via \`requestIdleCallback\` + first interaction) so the page loads fast and compilation is ready when you need it.

### 3. Better Errors and Syntax

Typst's error messages are human-readable — they tell you exactly what went wrong and where. The syntax is more modern and less verbose than LaTeX, making it approachable for users who want to write custom templates without a PhD in macro expansion.`,
      },
      {
        type: "component",
        component: CompilePipelineDiagram,
      },
      {
        type: "md",
        content: `The compilation pipeline has three stages:

1. **Render** — Each block renders itself to Typst source via a template function. Images are embedded as shadow files in the compiler's virtual filesystem.
2. **Compile** — The assembled Typst source is fed to the WASM compiler, which produces PDF bytes.
3. **Display** — The PDF is rendered in-browser using \`react-pdf\` and cached for the session.

All of this happens on your machine, in under a second.`,
      },
      {
        type: "md",
        content: `## Local-First Architecture

Underleaf stores everything in your browser's **IndexedDB** — documents, images, and version history. Nothing is uploaded to a server unless you explicitly export or share. This was a deliberate architectural decision with three goals in mind: **privacy**, **offline capability**, and **performance**.`,
      },
      {
        type: "component",
        component: LocalFirstDiagram,
      },
      {
        type: "md",
        content: `The storage layer is organized into three IndexedDB object stores:

- **drafts** — Document metadata and the full block array
- **images** — Uploaded image files (stored as blobs)
- **versions** — Automatic snapshots taken every 30 seconds (capped at 50 per document)

Auto-save debounces writes at 1 second, so rapid edits don't thrash the database. Version snapshots use a separate throttle so you always have recovery points without overwhelming storage.

### Why Local-First?

Most document editors treat the cloud as primary storage and the browser as a cache. We inverted this: the browser is primary, and any cloud features are additive layers on top. This means Underleaf works offline by default, with zero setup. There's no "save" button because there's nowhere remote to save to — the document is already persisted.`,
      },
      {
        type: "md",
        content: `## AI Agent

Underleaf includes an optional AI assistant that can modify documents on your behalf. The agent communicates via **SSE streaming** and uses **tool calling** to make precise, reversible edits to your document.

Unlike autocomplete plugins or chat-based assistants, Underleaf's agent operates directly on the block model:

- **addBlock** — Creates a new block of any type at a specified position
- **updateBlock** — Edits the data of an existing block (rewrites sections, formats code, generates tables)
- **removeBlock** — Deletes one or more blocks
- **reorderBlocks** — Moves blocks within the sequence
- **setBlocks** — Replaces the entire document (for major restructures)
- **setTitle** / **setPdfOption** — Modifies document-level metadata

The agent was designed to work within the block model's constraints: every edit is a single atomic operation on a typed data structure. This makes it easy to validate, undo, and audit the agent's changes.

### Session Architecture

When you start a chat, the agent loads the current document state into its context. Each subsequent message includes the latest block array and any tool results. Sessions are persisted to Cloudflare KV for continuity, but the document itself stays local — the agent receives a snapshot, not live access.

The agent uses OpenAI (via Groq) with an optional Google Gemini provider, rate-limited to prevent abuse. We use the Vercel AI SDK for streaming and tool orchestration.`,
      },
      {
        type: "md",
        content: `## Design Principles

Underleaf is guided by four design principles that inform every feature decision, from the block model to the AI agent to the typography of the editor itself.

### Visual over Code

Underleaf prioritizes visual interaction over code. Instead of writing \`\\textbf{bold}\` or setting CSS properties, users select, drag, and configure blocks through a visual interface. The goal is to make typesetting accessible to anyone who can use a drag-and-drop interface — no markup language required.

This doesn't mean we hide the underlying engine. Users who want to write custom Typst templates can do so via the source view. But the default path is visual: you see your document as you build it, and every action has a visible, immediate result.

### Instant Feedback

The compile cycle — from edit to PDF preview — happens in under a second. We optimized aggressively for this: lazy WASM initialization, debounced auto-save, cached PDF rendering. When you change a block, the editor debounces compilation, cancels in-flight compiles, and only re-renders when the result is ready.

This tight feedback loop changes how you work. Instead of "edit, save, wait, check, repeat," it's "edit, glance, edit, glance." The latency disappears into the background of your workflow.

### Privacy First

Data sovereignty shaped Underleaf's architecture from day one. The local-first storage model means:

- Documents never leave your device unless you explicitly export
- No background telemetry, analytics, or usage tracking
- The AI agent only sees what you send it — no passive data collection
- Version history is fully local and under your control

The AI agent is the only feature that communicates with a server, and it's entirely opt-in. When you send a message, only the message and a snapshot of your document's block data are transmitted — nothing more.

### Progressive Complexity

Underleaf starts simple and scales up. A new user can create a document in seconds: add a title, type some text, press Compile. But as they grow comfortable, the platform reveals deeper capabilities:

1. **Blocks** — New block types add structure (code blocks, math, charts)
2. **Templates** — Custom templates via Typst source editing
3. **AI Agent** — Natural language document manipulation
4. **Source View** — Raw Typst access for power users

Each layer is optional. The tool adapts to the user's needs, not the other way around.`,
      },
      {
        type: "md",
        content: `## Closing Thoughts

Underleaf is a bet that the best way to create documents isn't through more powerful markup languages or more feature-rich word processors — it's through a fundamentally different interaction model. Blocks as the unit of composition. Typst as the compilation engine. Local-first as the data model. AI as an assistive layer, not a replacement.

The result is a tool that's fast, private, and genuinely pleasant to use. And it's still early — there's much more to build.

*If you're interested in the technical details, check out the [source code](https://github.com/anomalyco/underleaf) or dive into the [help center](/help) for specific feature guides.*`,
      },
    ],
  },
]

export function getBlogPost(slug: string): BlogPost | undefined {
  return blogPosts.find((post) => post.slug === slug)
}
