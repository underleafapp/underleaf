export type ContentBlock =
  | { type: "p"; text: string }
  | { type: "ul"; items: string[] }
  | { type: "kbd-list"; items: { key: string; desc: string }[] }
  | { type: "badges"; items: string[] }
  | { type: "separator" }
  | { type: "callout"; text: string; variant?: "tip" | "warning" | "info" }
  | { type: "shortcut-table"; shortcuts: { keys: string; action: string; context?: string }[] }

export interface GuideSection {
  heading: string
  content: ContentBlock[]
}

export const guides = [
  {
    slug: "getting-started",
    title: "Getting Started",
    description: "Learn how to create your first document with Underleaf",
  },
  {
    slug: "node-types",
    title: "Node Types Guide",
    description: "Reference for the rich-content nodes supported by Underleaf",
  },
  {
    slug: "keyboard-shortcuts",
    title: "Keyboard Shortcuts",
    description: "Shortcuts to speed up editing and compiling",
  },
  {
    slug: "tips",
    title: "Tips & Tricks",
    description: "Practical tips for writing, organizing, and exporting documents",
  },
  {
    slug: "about",
    title: "About Underleaf",
    description: "Technology, privacy, and version information",
  },
]

export const guideContent: Record<string, { title: string; sections: GuideSection[] }> = {
  "getting-started": {
    title: "Getting Started",
    sections: [
      {
        heading: "What is Underleaf?",
        content: [
          { type: "p", text: "Underleaf is a rich document editor for creating polished PDFs. Documents use Plate/Slate JSON as their canonical content model, so formatting, links, tables, media metadata, and plugin fields remain intact while you edit." },
          { type: "badges", items: ["Cloud storage", "No account needed", "Optional AI", "PDF export"] },
        ],
      },
      {
        heading: "Quick Start",
        content: [
          { type: "ul", items: [
            "Create a document from File → New Draft or the New Document button",
            "Write in the Plate editor and use the slash/insert controls to add rich-content nodes",
            "Open document settings to choose publishing options such as paper size and margins",
            "Compile to preview the PDF, then export PDF or DOCX when it is ready",
          ] },
        ],
      },
      {
        heading: "Saving and Versions",
        content: [
          { type: "p", text: "Your document is saved automatically after edits. Version snapshots preserve the complete V2 content, title, publishing settings, and variables so a previous state can be restored without a lossy conversion. Open Version history from the command palette, the document's more-options menu, or File > Version History (Cmd+Alt+Y in the desktop app) to browse saved versions newest first, preview one, and restore it. Restoring first saves your current version as \"Before restore\", replaces the content as a single edit you can undo with Cmd+Z, and is then saved automatically." },
          { type: "kbd-list", items: [
            { key: "Cmd+S", desc: "Save the current document" },
            { key: "Cmd+Alt+Y", desc: "Open Version history (desktop app)" },
            { key: "Cmd+Z", desc: "Undo the latest edit" },
            { key: "Cmd+Shift+Z", desc: "Redo an edit" },
          ] },
        ],
      },
      {
        heading: "Inline AI and External Agents",
        content: [
          { type: "p", text: "Select text and use inline AI to rewrite, fix grammar, summarize, or make it more formal. Each suggestion is shown as a diff you accept or reject. To work with a coding agent such as Claude Code or Codex, connect it through the Underleaf CLI or MCP server from Settings." },
          { type: "callout", variant: "info", text: "Review the changes in the editor before exporting." },
        ],
      },
    ],
  },
  "node-types": {
    title: "Node Types Guide",
    sections: [
      {
        heading: "Text and Structure",
        content: [
          { type: "p", text: "Underleaf supports paragraphs, headings, block quotes, ordered and unordered lists, list items, horizontal rules, page breaks, and other standard Plate elements. Text nodes can carry rich marks such as bold, italic, underline, code, color, and links." },
          { type: "badges", items: ["Paragraph", "Heading", "Block quote", "Lists", "Page break", "Divider"] },
        ],
      },
      {
        heading: "Rich Content",
        content: [
          { type: "p", text: "Rich-content plugins add code blocks, math, tables, images, charts, Mermaid diagrams, callouts, and structured document sections. Plugin-specific fields are stored on their Plate nodes and are preserved by ordinary edits." },
          { type: "badges", items: ["Code", "Math", "Table", "Image", "Chart", "Mermaid", "Callout"] },
        ],
      },
      {
        heading: "Stable Node IDs",
        content: [
          { type: "p", text: "Every top-level node has a stable ID. External agents use these IDs when addressing content, which keeps edits targeted even when neighboring content changes. New nodes receive fresh IDs and duplicate IDs are rejected." },
          { type: "callout", variant: "tip", text: "When sharing a document with an agent, refer to content by its visible heading or a short description; the editor handles the stable IDs." },
        ],
      },
    ],
  },
  "keyboard-shortcuts": {
    title: "Keyboard Shortcuts",
    sections: [
      {
        heading: "Editing",
        content: [
          { type: "kbd-list", items: [
            { key: "Cmd+Z", desc: "Undo" },
            { key: "Cmd+Shift+Z", desc: "Redo" },
            { key: "Cmd+A", desc: "Select content in the editor" },
            { key: "Cmd+K", desc: "Add or edit a link" },
            { key: "Escape", desc: "Close the active popover or dialog" },
          ] },
        ],
      },
      {
        heading: "Document Actions",
        content: [
          { type: "kbd-list", items: [
            { key: "Cmd+S", desc: "Save" },
            { key: "Cmd+Enter", desc: "Compile PDF" },
            { key: "Cmd+Shift+Enter", desc: "Compile and download PDF" },
          ] },
        ],
      },
    ],
  },
  tips: {
    title: "Tips & Tricks",
    sections: [
      {
        heading: "Keep Documents Organized",
        content: [
          { type: "p", text: "Use headings to create a useful outline and keep related content together. Search, favorites, and version snapshots help organize larger document collections." },
          { type: "ul", items: [
            "Use descriptive document titles",
            "Choose consistent heading levels for a clean table of contents",
            "Press Cmd+S to save a version before a substantial rewrite; restore it later from Version history",
          ] },
        ],
      },
      {
        heading: "Compile with Confidence",
        content: [
          { type: "p", text: "Compilation happens in the browser. If a publishing option or node causes an error, read the diagnostic beside the preview, correct the relevant content, and compile again. Inline AI or a connected agent can help repair a compile error while preserving unrelated nodes." },
        ],
      },
      {
        heading: "Imports",
        content: [
          { type: "p", text: "PDF, DOCX, and Markdown imports are converted directly into Plate content. Review imported content before saving, especially tables, images, and page boundaries." },
        ],
      },
    ],
  },
  about: {
    title: "About Underleaf",
    sections: [
      {
        heading: "Technology",
        content: [
          { type: "p", text: "Underleaf uses Plate/Slate JSON for editing and Typst WebAssembly for in-browser PDF compilation. The V2 document value is the only persisted content model." },
          { type: "badges", items: ["Plate", "Slate", "Typst", "WebAssembly"] },
        ],
      },
      {
        heading: "Privacy",
        content: [
          { type: "p", text: "Documents are stored securely when cloud save is enabled. AI features are optional; when used, the relevant excerpt of the document is sent to the selected provider to produce the requested edit." },
        ],
      },
      {
        heading: "Unsupported Legacy Files",
        content: [
          { type: "callout", variant: "warning", text: "Old block-format .underleaf files and documents are not migrated. They are intentionally rejected as unsupported legacy format; open or import a V2 document instead." },
        ],
      },
    ],
  },
}
