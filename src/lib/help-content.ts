export type ContentBlock =
  | { type: "p"; text: string }
  | { type: "ul"; items: string[] }
  | { type: "kbd-list"; items: { key: string; desc: string }[] }
  | { type: "badges"; items: string[] }
  | { type: "separator" }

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
    slug: "block-types",
    title: "Block Types Guide",
    description: "Comprehensive reference for all 15 block types",
  },
  {
    slug: "keyboard-shortcuts",
    title: "Keyboard Shortcuts",
    description: "All available keyboard shortcuts to speed up your workflow",
  },
  {
    slug: "tips",
    title: "Tips & Tricks",
    description: "Power-user tips, hidden features, and best practices",
  },
  {
    slug: "about",
    title: "About Underleaf",
    description: "Technology, data privacy, and version information",
  },
]

export const guideContent: Record<string, { title: string; sections: GuideSection[] }> = {
  "getting-started": {
    title: "Getting Started",
    sections: [
      {
        heading: "What is Underleaf?",
        content: [
          { type: "p", text: "Underleaf is a document editor that turns assignments and reports into beautiful PDFs. You compose documents as blocks (cover page, sections, code, images, math, charts, and more), arrange them with drag-and-drop, and compile to PDF using the Typst typesetting engine — entirely in your browser." },
          { type: "badges", items: ["No account needed", "100% offline", "No server uploads", "Free"] },
        ],
      },
      {
        heading: "Quick Start",
        content: [
          { type: "ul", items: [
            "Press N or click File → New Draft to create a document",
            "Give it a title, then add blocks from the Insert menu or the blocks toolbar",
            "Select a block in the left sidebar and edit its content in the center panel",
            "Click the Compile button (▶) or press ⏎ to preview your PDF",
            "Press ⇧⏎ to compile and download the PDF file",
          ]},
        ],
      },
      {
        heading: "The Editor Interface",
        content: [
          { type: "p", text: "Desktop layout has three columns: left sidebar (block list), center (block editor), right panel (PDF preview). On mobile, the sidebars become slide-in sheets." },
        ],
      },
      {
        heading: "Adding Blocks",
        content: [
          { type: "ul", items: [
            "Insert menu: File → Insert (desktop only)",
            "Blocks toolbar: the grid of block type buttons at the bottom of the left sidebar",
            "Quick-add: buttons shown in empty states when no blocks exist",
            "Image drag-drop: drag image files from your computer onto the block list",
          ]},
          { type: "badges", items: ["15 block types", "Cover, Section, Code, Image, Math, Table, Chart, Problem, TOC, Appendix, Divider, Page Break, Callout, Block Quote, Group"] },
        ],
      },
      {
        heading: "Selecting & Editing Blocks",
        content: [
          { type: "p", text: "Click any block in the sidebar to select it — the center panel shows its editor. Each block type has unique fields and controls." },
          { type: "p", text: "Double-click a block's name in the sidebar to rename it inline. Press Enter to confirm or Escape to cancel. This helps keep your document organized." },
        ],
      },
      {
        heading: "Arranging & Organizing",
        content: [
          { type: "p", text: "Drag the grip handle (six dots) on any block to reorder it in the sidebar. You can also drag blocks into a Group to nest them." },
          { type: "ul", items: [
            "Selection mode: click the ⋯ menu next to the title → \"Select blocks\" to enter multi-select mode",
            "Bulk operations: select multiple blocks to group, delete, or rearrange them",
            "Ungroup: select a group block and click \"Ungroup\" above its editor",
            "Nested groups: groups can contain other groups for deeper organization",
          ]},
        ],
      },
      {
        heading: "Compiling & Exporting",
        content: [
          { type: "kbd-list", items: [
            { key: "⏎", desc: "Compile PDF (preview in right panel)" },
            { key: "⇧⏎", desc: "Compile and download PDF immediately" },
          ]},
          { type: "p", text: "The preview panel shows the rendered PDF. Enable \"Show Source Tab\" in Settings to view the generated Typst source code alongside the preview — useful for learning or debugging." },
          { type: "p", text: "Export as Word (.docx) from File → Export → Export as Word. Layout may differ from PDF since Typst handles typesetting differently than Word." },
        ],
      },
      {
        heading: "Document Settings",
        content: [
          { type: "p", text: "Open Settings (gear icon in the toolbar) or use the Document menu to configure:" },
          { type: "badges", items: ["Page numbers", "Header & Footer", "Syntax highlighting", "Label prefixes", "Accent color", "Margins", "Paper size"] },
          { type: "ul", items: [
            "Page numbers: toggle on/off, set starting number and offset",
            "Label prefixes: customize auto-numbering for figures, tables, code, and equations (e.g. \"Fig.\" instead of \"Figure\")",
            "Accent color: sets the color for headings, links, table strokes, and list markers throughout the PDF",
            "Margins: Compact (1.5cm), Normal (2.5cm), Wide (3.5cm)",
            "Paper size: A4 or US Letter",
            "Enforce mandatory fields: require cover title and author before compiling",
          ]},
        ],
      },
      {
        heading: "Saving, Versions & Undo",
        content: [
          { type: "ul", items: [
            "Auto-save: saves to your browser 1 second after any change",
            "Manual save: press S or go to File → Save",
            "Version snapshots: created every 30 seconds and after every successful compile (up to 50 per draft)",
            "Version history: press H to browse and restore any previous version",
            "Undo/redo: supports up to 50 steps (Z to undo, ⇧Z or Y to redo)",
          ]},
        ],
      },
      {
        heading: "Customizing the Toolbar",
        content: [
          { type: "p", text: "The top toolbar is fully customizable. Hold ⌘ (Cmd) and drag any button to reorder. Use View → Quick Actions to show/hide individual buttons and add visual separators between groups." },
        ],
      },
      {
        heading: "Theme",
        content: [
          { type: "p", text: "Switch between Light, Dark, and System themes from the toolbar toggle, View menu (desktop), or Settings (mobile). The System option follows your OS preference." },
        ],
      },
      {
        heading: "Privacy & Offline Use",
        content: [
          { type: "p", text: "Your documents are stored in your browser's IndexedDB — no cloud sync, no automatic uploads. PDF compilation runs entirely in-browser via WebAssembly. You can work completely offline for all editing and PDF generation." },
          { type: "p", text: "The optional AI Agent (Sparkles icon) sends your current document blocks and chat message to a Cloudflare function, which forwards it to Groq (Llama) or Google Gemini to generate a response. Chat sessions are stored in Cloudflare KV so you can resume conversations. This feature is entirely optional — you can use every other part of Underleaf without ever opening it." },
          { type: "badges", items: ["Local document storage", "No tracking", "Optional AI (opt-in)", "Offline capable"] },
        ],
      },
    ],
  },
  "block-types": {
    title: "Block Types Guide",
    sections: [
      {
        heading: "Cover Page",
        content: [
          { type: "badges", items: ["Centered", "Minimal", "Academic"] },
          { type: "p", text: "Fields: title, author, subject, date, college, registration number, and custom label/value lines." },
          { type: "ul", items: [
            "Centered: large centered title with metadata below — default style",
            "Minimal: left-aligned bold title with gray separator line and compact metadata",
            "Academic: college header with rule, structured fields, and custom lines",
          ]},
          { type: "p", text: "Tip: enable \"Enforce Mandatory Fields\" in Document settings to require title and author before compiling." },
        ],
      },
      {
        heading: "Section",
        content: [
          { type: "badges", items: ["Plain", "Decorative"] },
          { type: "ul", items: [
            "Variants: Plain (standard Typst heading), Decorative (indigo vertical bar accent)",
            "Heading level: H1 through H6",
            "Alignment: left, center, or right",
          ]},
          { type: "p", text: "The body editor supports bold, italic, underline, inline code, bullet lists, ordered lists, blockquotes, code blocks, links, and headings. Tip: use consistent heading levels to get a useful auto-generated Table of Contents." },
        ],
      },
      {
        heading: "Code Block",
        content: [
          { type: "badges", items: ["Python", "JavaScript", "TypeScript", "Java", "C++", "Rust", "Go", "Bash", "SQL", "HTML", "CSS", "JSON", "YAML", "Markdown"] },
          { type: "p", text: "Fields: language (16 options), code editor, caption. Variants: Default (bordered, gray background), Minimal, Bordered, Terminal (dark background)." },
          { type: "p", text: "Syntax highlighting can be toggled globally in settings. Captions auto-number when code labels are enabled." },
        ],
      },
      {
        heading: "Image",
        content: [
          { type: "p", text: "Fields: image file (drag or pick), caption, alignment (left/center/right), width (25–100% slider), border radius (0–20pt)." },
          { type: "p", text: "Accepts JPEG, PNG, GIF, WebP, SVG. Max file size: 10 MB. Tip: drag image files directly onto the block list to add them — no Insert menu needed." },
        ],
      },
      {
        heading: "Math Equation",
        content: [
          { type: "p", text: "Fields: equation (LaTeX/Typst notation), display mode (block or inline), caption. Block mode centers the equation; inline mode flows with text." },
          { type: "p", text: "A live preview compiles 600ms after you stop typing and renders as a mini PDF — check your notation before compiling the full document." },
        ],
      },
      {
        heading: "Table",
        content: [
          { type: "badges", items: ["Default", "Minimal"] },
          { type: "p", text: "Fields: caption, toggle header visibility, editable rows/columns. Add or remove columns and rows with buttons around the table grid." },
          { type: "p", text: "Variants: Default (grid with shaded header row), Minimal (no strokes). Enable table labels in settings to auto-number with a custom prefix (default \"Table\")." },
        ],
      },
      {
        heading: "Bar Chart",
        content: [
          { type: "p", text: "Fields: title, data labels, datasets (label, values, color), caption, bar corner radius (0–10), show values on bars toggle." },
          { type: "p", text: "Each dataset has an individual color picker with 22 preset swatches. Charts render as native Typst drawings (not images) in the PDF. Click \"Sample\" to auto-fill example data." },
        ],
      },
      {
        heading: "Problem",
        content: [
          { type: "badges", items: ["Standard", "Compact", "Boxed"] },
          { type: "p", text: "Fields: number (auto-increments), question, solution." },
          { type: "ul", items: [
            "Standard: section heading \"Problem N\" with separated question and solution",
            "Compact: inline bold problem number with italic solution text",
            "Boxed: bordered container around the problem",
          ]},
          { type: "p", text: "The problem number auto-increments when you add new problem blocks, but you can override it manually." },
        ],
      },
      {
        heading: "Table of Contents",
        content: [
          { type: "p", text: "Auto-generates a TOC from your section headings. Fields: title (default \"Table of Contents\"). Rendered as Typst's #outline() during compilation." },
          { type: "p", text: "Tip: place the TOC early and use consistent heading levels in Section blocks for best results." },
        ],
      },
      {
        heading: "Appendix",
        content: [
          { type: "p", text: "Supplementary material with a title and rich text body (same editor as Section blocks). Appendices appear after the main content in the compiled PDF." },
        ],
      },
      {
        heading: "Divider (Horizontal Rule)",
        content: [
          { type: "badges", items: ["Line", "Dashed", "Dotted", "Thick", "Spacer"] },
          { type: "p", text: "A thematic break between sections. Five variants: Line (thin solid), Dashed, Dotted, Thick (3pt gray), Spacer (vertical space only)." },
        ],
      },
      {
        heading: "Page Break",
        content: [
          { type: "p", text: "Forces a page break at the block's position. No configuration needed. Use to ensure sections or appendices start on a fresh page." },
        ],
      },
      {
        heading: "Group",
        content: [
          { type: "p", text: "A container for multiple blocks. Fields: title, child blocks (any type including other groups). Groups can be expanded/collapsed in the sidebar." },
          { type: "ul", items: [
            "Create: select multiple blocks in selection mode → click \"Group N\"",
            "Ungroup: select the group → click \"Ungroup\" above its editor",
            "Drag blocks into an expanded group to add them",
            "Groups can be nested for deeper organization",
          ]},
        ],
      },
      {
        heading: "Callout",
        content: [
          { type: "badges", items: ["Info", "Warning", "Tip", "Danger", "Note"] },
          { type: "p", text: "A highlighted callout box for important information, warnings, tips, or notes. Content is written in Markdown." },
          { type: "ul", items: [
            "Info: blue accent (default) — general information",
            "Warning: amber accent — cautions and warnings",
            "Tip: green accent — helpful tips and suggestions",
            "Danger: red accent — critical warnings",
            "Note: gray accent — neutral notes",
          ]},
        ],
      },
      {
        heading: "Block Quote",
        content: [
          { type: "badges", items: ["Bordered", "Minimal"] },
          { type: "p", text: "A styled block quotation with optional citation. Fields: quote (Markdown), citation (optional plain text)." },
          { type: "ul", items: [
            "Bordered: left stroke border with muted background — default style",
            "Minimal: soft background without border",
          ]},
          { type: "p", text: "The citation appears as an right-aligned attribution below the quote when provided." },
        ],
      },
    ],
  },
  "keyboard-shortcuts": {
    title: "Keyboard Shortcuts",
    sections: [
      {
        heading: "Global",
        content: [
          { type: "kbd-list", items: [
            { key: "N", desc: "New draft" },
            { key: "S", desc: "Save now" },
            { key: "Z", desc: "Undo" },
            { key: "⇧Z", desc: "Redo (or Y)" },
            { key: "H", desc: "Open version history" },
            { key: "⏎", desc: "Compile PDF (show preview)" },
            { key: "⇧⏎", desc: "Compile & download PDF" },
            { key: "?", desc: "Open help center" },
          ]},
        ],
      },
      {
        heading: "Menubar (Desktop)",
        content: [
          { type: "kbd-list", items: [
            { key: "⌘N", desc: "New draft" },
            { key: "⌘S", desc: "Save" },
            { key: "⌘Z", desc: "Undo" },
            { key: "⌘⇧Z", desc: "Redo" },
            { key: "⌘⏎", desc: "Compile PDF" },
            { key: "⌘⇧⏎", desc: "Download PDF" },
            { key: "⌘H", desc: "Version history" },
          ]},
        ],
      },
      {
        heading: "Rich Text Editor",
        content: [
          { type: "p", text: "These shortcuts work when editing Section or Appendix block content." },
          { type: "kbd-list", items: [
            { key: "⌘B", desc: "Bold" },
            { key: "⌘I", desc: "Italic" },
            { key: "⌘U", desc: "Underline" },
            { key: "⌘K", desc: "Insert link" },
            { key: "⌘⇧7", desc: "Ordered list" },
            { key: "⌘⇧8", desc: "Bullet list" },
          ]},
        ],
      },
      {
        heading: "Block Editing",
        content: [
          { type: "kbd-list", items: [
            { key: "Double-click", desc: "Rename block in sidebar" },
            { key: "Enter", desc: "Confirm rename" },
            { key: "Escape", desc: "Cancel rename" },
            { key: "Tab", desc: "Insert 2 spaces in textareas" },
          ]},
        ],
      },
    ],
  },
  "tips": {
    title: "Tips & Tricks",
    sections: [
      {
        heading: "Rename Blocks for Clarity",
        content: [
          { type: "p", text: "Double-click any block's name in the sidebar to rename it. This is useful when you have multiple sections or code blocks — giving them descriptive names keeps your document organized." },
        ],
      },
      {
        heading: "Drag Images from Your Computer",
        content: [
          { type: "p", text: "Drag image files (JPEG, PNG, GIF, WebP, SVG) directly from your file explorer onto the block list. Multiple files can be dropped at once — each becomes an Image block. Much faster than using the Insert menu." },
        ],
      },
      {
        heading: "Use Tab in Textareas",
        content: [
          { type: "p", text: "In code editors, math equations, and problem fields, pressing Tab inserts 2 spaces instead of moving focus. Great for indenting code or aligning equations." },
        ],
      },
      {
        heading: "Selection Mode for Bulk Operations",
        content: [
          { type: "p", text: "Click the ⋯ (ellipsis) next to the document title → \"Select blocks\" to enter selection mode. Checkboxes appear — select multiple blocks to delete them all at once or group them into a container. Essential for reorganizing large documents." },
        ],
      },
      {
        heading: "Equation Live Preview",
        content: [
          { type: "p", text: "Math blocks automatically compile a live preview 600ms after you stop typing. It renders as a mini PDF so you can verify your notation before compiling the full document. Errors are hidden to avoid distraction." },
        ],
      },
      {
        heading: "Customize the Toolbar",
        content: [
          { type: "p", text: "Hold ⌘ (Cmd) and drag any toolbar button to reorder it. Open View → Quick Actions to show/hide individual buttons and add visual separators. Your layout is saved automatically." },
        ],
      },
      {
        heading: "Group Blocks to Stay Organized",
        content: [
          { type: "p", text: "Groups let you nest related blocks together. Collapse a group to save sidebar space, expand it to see contents. Create groups from existing blocks using selection mode, or add a blank Group block and drag blocks into it." },
        ],
      },
      {
        heading: "Version History as Safety Net",
        content: [
          { type: "p", text: "Versions save automatically every 30 seconds and after every compile (up to 50 per draft). Press H anytime to see each version's timestamp, title, and block count. Click any version to restore your entire document." },
        ],
      },
      {
        heading: "Custom Label Prefixes",
        content: [
          { type: "p", text: "In Document settings, set separate prefixes for figures, tables, code, and equations — e.g. \"Fig.\" instead of \"Figure\". Each can be independently enabled or disabled. The prefix applies to all blocks of that type." },
        ],
      },
      {
        heading: "Accent Color for Theming",
        content: [
          { type: "p", text: "Set an accent color in Document settings to theme your PDF headings, links, table strokes, and list markers. Pick any hex color or choose from 22 preset swatches." },
        ],
      },
      {
        heading: "View the Typst Source",
        content: [
          { type: "p", text: "Enable \"Show Source Tab\" in Settings to see the Typst code generated from your blocks. You can copy it to clipboard or download as a .typ file. Great for learning Typst or debugging layout." },
        ],
      },
      {
        heading: "Work Across Multiple Drafts",
        content: [
          { type: "p", text: "Switch between recent drafts using the dropdown (chevron icon) next to the title. The landing page shows your 5 most recent drafts; the menubar lists 10. Drafts save automatically when you switch." },
        ],
      },
    ],
  },
  about: {
    title: "About Underleaf",
    sections: [
      {
        heading: "What is Underleaf?",
        content: [
          { type: "p", text: "Underleaf (stylized in lowercase) is a document editor for students and professionals that transforms assignments into beautiful PDFs. It runs entirely in the browser — no installation, no account, no server uploads." },
        ],
      },
      {
        heading: "Technology Stack",
        content: [
          { type: "p", text: "Built with React 19, TypeScript, Vite, and TanStack Router. PDF compilation uses Typst via WebAssembly (@myriaddreamin/typst-ts-web-compiler) — the entire typesetting engine runs in your browser. Rich text editing uses TipTap. Charts are drawn with Chart.js. The desktop app (Tauri) adds native file dialogs." },
        ],
      },
      {
        heading: "Data Privacy",
        content: [
          { type: "p", text: "Your documents, images, and version history are stored locally in your browser's IndexedDB. They are never automatically uploaded or synced. PDF compilation runs entirely in-browser via WebAssembly. The app has no tracking, analytics, or telemetry." },
          { type: "p", text: "The optional AI Agent (Sparkles icon) sends your current document blocks and chat messages to a Cloudflare function, which forwards them to Groq (Llama) or Google Gemini. Chat sessions are stored in Cloudflare KV for continuity. The AI feature is opt-in — no document data is sent anywhere unless you explicitly open and use it." },
          { type: "badges", items: ["Local document storage", "No tracking", "Optional AI (opt-in)", "No account needed"] },
        ],
      },
    ],
  },
}
