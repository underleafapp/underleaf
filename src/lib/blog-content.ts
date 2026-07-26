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
        content: `Underleaf is a document editor that compiles to beautiful PDFs. Unlike LaTeX or Google Docs, it uses a **block-based visual canvas** powered by Typst. No markup language required, no fighting with a toolbar.

This post explains how it works under the hood.`,
      },
      {
        type: "md",
        content: `## The Block Model

Every document in Underleaf is a sequence of independent blocks. There are 14 block types, and each one carries its own data, validation rules, and rendering logic. You add, remove, and reorder them on a visual canvas.

Each block is self-contained: it knows how to render itself to Typst source, validate its data, and present its editing interface. This separation keeps the editor predictable and lets us compile blocks independently.`,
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

This categorization affects how blocks compile and how the editor organizes them in the insert menu.

### Composing with Blocks

When you drag a block into position, you're building a linear sequence that maps directly to a document outline. The editor maintains this sequence with undo/redo and auto-save built in.

The block model simplifies collaboration and AI integration: every operation (reorder, insert, delete, edit) touches exactly one block at a time. There's no complex DOM to reconcile, no conflicting cursor positions.`,
      },
      {
        type: "md",
        content: `## Why Typst?

Underleaf compiles documents to PDF using **Typst**. Here's why we chose it over LaTeX.

### 1. Compilation Speed

Typst compiles orders of magnitude faster than LaTeX. For a typical academic document, compilation completes in a few hundred milliseconds in-browser via WebAssembly. LaTeX, in contrast, often takes 5-30 seconds, even on powerful servers. This speed enables Underleaf's instant preview loop: you edit, and the PDF updates in under a second.

### 2. In-Browser Execution

Typst compiles to WebAssembly, which means the entire compiler runs in your browser. No server round-trips, no queue waiting, no network dependency. We initialize the compiler lazily in the background so the page loads fast and compilation is ready when you need it.

### 3. Better Errors and Syntax

Typst's error messages are human-readable; they tell you exactly what went wrong and where. The syntax is more modern and less verbose than LaTeX, making it approachable for users who want to write custom templates without a PhD in macro expansion.`,
      },
      {
        type: "component",
        component: CompilePipelineDiagram,
      },
      {
        type: "md",
        content: `The compilation pipeline has three stages:

1. **Render** — Each block renders itself to Typst source. Images are embedded directly into the compiler.
2. **Compile** — The assembled Typst source is compiled to PDF in your browser.
3. **Display** — The PDF is rendered on screen and cached for the session.

All of this happens on your machine, in under a second.`,
      },
      {
        type: "md",
        content: `## Local-First Architecture

Underleaf stores everything in your browser's **IndexedDB**: documents, images, and version history. Nothing reaches a server unless you explicitly export or share. We made this choice for privacy, offline capability, and performance.`,
      },
      {
        type: "component",
        component: LocalFirstDiagram,
      },
      {
        type: "md",
        content: `The storage layer uses IndexedDB with four object stores:

- **drafts** — Document metadata and the full block array
- **images** — Uploaded image files
- **versions** — Automatic snapshots taken every 30 seconds
- **chat-cache** — Cached AI chat sessions

Auto-save waits before writing, so rapid edits don't overwhelm storage. Version snapshots give you recovery points without wasting space.

### Why Local-First?

Most document editors treat the cloud as primary storage and the browser as a cache. Underleaf flips that: the browser is primary, and cloud features are optional. This means it works offline by default. There's no "save" button because there's nowhere to upload to.`,
      },
      {
        type: "md",
        content: `## AI Agent

Underleaf includes an optional AI assistant that can modify documents on your behalf. The agent communicates via streaming and uses **tool calling** to make precise, reversible edits to your document.

Unlike autocomplete plugins or chat-based assistants, Underleaf's agent operates directly on the block model:

- **addBlock** — Creates a new block of any type at a specified position
- **updateBlock** — Edits the data of an existing block (rewrites sections, formats code, generates tables)
- **removeBlock** — Deletes one or more blocks
- **reorderBlocks** — Moves blocks within the sequence
- **setBlocks** — Replaces the entire document (for major restructures)
- **setTitle** / **setPdfOption** — Modifies document-level metadata

The agent operates within the block model: every edit touches one block at a time, which keeps validation and undo simple.

### Session Architecture

When you start a chat, the agent loads the current document state into its context. Each subsequent message includes the latest block array and any tool results. Sessions are saved for continuity, but the document itself stays local; the agent receives a snapshot, not live access.`,
      },
      {
        type: "md",
        content: `## Design Principles

### Visual over Code

Underleaf prioritizes visual interaction over code. Instead of writing \`\\textbf{bold}\` or setting CSS properties, users select, drag, and configure blocks through a visual interface. The goal is to make typesetting accessible to anyone who can use a drag-and-drop interface with no markup language required.

This doesn't mean we hide the engine. Users who want to write custom Typst templates can export the source and edit it externally. But the default path is visual: you see your document as you build it, and every action has a visible, immediate result.

### Instant Feedback

The compile cycle, from edit to PDF preview, happens in under a second. We built for this: the compiler starts in the background, auto-save waits for pauses, and PDF renders are cached. When you change a block, the editor cancels any in-progress compilation and re-renders when the result is ready.

This changes how you work. Instead of "edit, save, wait, check, repeat," it's "edit, glance, edit, glance." The latency fades into the background.

### Privacy First

The local-first storage model means:

- Documents never leave your device unless you explicitly export
- No background telemetry, analytics, or usage tracking
- The AI agent only sees what you send it — no passive data collection
- Version history is fully local and under your control

The AI agent is the only feature that communicates with a server, and it's entirely opt-in. When you send a message, only the message and a snapshot of your document's block data are transmitted and nothing more.

### Progressive Complexity

A new user can create a document in seconds: add a title, type some text, press Compile. As they get comfortable, more capabilities become available:

1. **Blocks** — New block types add structure (code blocks, math, charts)
2. **Templates** — Custom templates via Typst source editing
3. **AI Agent** — Natural language document manipulation
4. **Source View** — Raw Typst access for power users

Each layer is optional.`,
      },
      {
        type: "md",
        content: `## Closing Thoughts

Underleaf bets on a different approach: blocks as the unit of composition, Typst as the engine, local-first storage, and AI as an assistive layer. It's fast, private, and still early enough that there's plenty left to build.

*Check the [help center](/help) for specific feature guides.*`,
      },
    ],
  },
]

export function getBlogPost(slug: string): BlogPost | undefined {
  return blogPosts.find((post) => post.slug === slug)
}
