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
    slug: "block-types",
    title: "Block Types Guide",
    description: "Comprehensive reference for all 24 block types",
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
          { type: "p", text: "Underleaf is a document editor that turns assignments and reports into beautiful PDFs. You compose documents as blocks (sections, code, images, math, charts, and more), arrange them with drag-and-drop, and compile to PDF using the Typst typesetting engine, entirely in your browser." },
          { type: "badges", items: ["Cloud storage", "No account needed", "Optional AI (opt-in)", "Free"] },
        ],
      },
      {
        heading: "Quick Start",
        content: [
          { type: "ul", items: [
            "Press ⌥⌘N (macOS) / Ctrl+Alt+N (Windows, Linux) or click File → New Draft to create a document",
            "Give it a title, then add blocks from the Insert menu or the blocks toolbar",
            "Select a block in the left sidebar and edit its content in the center panel",
            "Click the Compile button (▶) or press ⌘⏎ (macOS) / Ctrl+⏎ (Windows, Linux) to preview your PDF",
            "Press ⌘⇧⏎ (macOS) / Ctrl+Shift+⏎ (Windows, Linux) to compile and download the PDF file",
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
          { type: "badges", items: ["24 block types", "Section, Code, Image, Math, Bar Chart, Problem, Table, TOC, Appendix, Divider, Page Break, Callout, Block Quote, Definition, Contact, Experience, Education, Project, List, Footnote, Cross-Reference, Bibliography, Shape"] },
        ],
      },
      {
        heading: "Selecting & Editing Blocks",
        content: [
          { type: "p", text: "Click any block in the sidebar to select it. The center panel shows its editor. Each block type has unique fields and controls." },
          { type: "p", text: "Double-click a block's name in the sidebar to rename it inline. Press Enter to confirm or Escape to cancel. This helps keep your document organized." },
        ],
      },
      {
        heading: "Arranging & Organizing",
        content: [
          { type: "p", text: "Drag the grip handle (six dots) on any row in the Blocks sidebar to reorder it. The outline mirrors your document's heading hierarchy, so you can collapse sections or search across all block content." },
          { type: "ul", items: [
            "Selection mode: click the ⋯ menu next to the title → \"Select blocks\" to enter multi-select mode",
            "Bulk operations: select multiple blocks to delete or rearrange them",
          ]},
        ],
      },
      {
        heading: "The Document Canvas",
        content: [
          { type: "p", text: "All blocks live on one continuous canvas. The block you're working on expands into its editor; everything else stays readable as a live preview. Scroll the page and blocks activate automatically as they reach the top — click any preview to jump in, or pick a row from the outline." },
          { type: "kbd-list", items: [
            { key: "↑ / ↓", desc: "Previous / next block (when not typing)" },
            { key: "Alt+↑ / Alt+↓", desc: "Previous / next block (also while typing)" },
            { key: "Enter", desc: "At the end of a text block, create the next one" },
            { key: "Backspace", desc: "On an empty text block, remove it" },
            { key: "Escape", desc: "Collapse the active block back to its preview" },
          ]},
          { type: "p", text: "Use the sliders icon at the top right of the canvas to switch column width and text size. Drag the ⠿ handle to reorder blocks, and \"+\" to insert any block type." },
        ],
      },
      {
        heading: "Compiling & Exporting",
        content: [
          { type: "kbd-list", items: [
            { key: "Cmd+Enter", desc: "Compile PDF (preview in right panel)" },
            { key: "Cmd+Shift+Enter", desc: "Compile and download PDF immediately" },
          ]},
          { type: "p", text: "The preview panel shows the rendered PDF. Enable \"Show Source Tab\" in Settings to view the generated Typst source code alongside the preview, which is useful for learning or debugging." },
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
            "Paper size: A4, US Letter, Legal, A3, A5, or B5",
            "Enforce mandatory fields: require the cover page title and author before compiling",
          ]},
        ],
      },
      {
        heading: "Saving, Versions & Undo",
        content: [
          { type: "ul", items: [
            "Auto-save: saves to the cloud 1.5 seconds after any change",
            "Manual save: press Cmd+S (Ctrl+S on Windows, Linux) or go to File → Save",
            "Version snapshots: created every 30 seconds and after every successful compile (up to 100 per draft)",
            "Version history: press Cmd+Alt+Y (Ctrl+Alt+Y on Windows, Linux) to browse and restore any previous version",
            "Undo/redo: supports up to 50 steps (Z to undo, ⇧Z or Y to redo)",
          ]},
        ],
      },
      {
        heading: "Customizing the Toolbar",
        content: [
          { type: "p", text: "The top toolbar is fully customizable. Hold Cmd (macOS) / Ctrl (Windows, Linux) and drag any button to reorder. Use View → Quick Actions to show/hide individual buttons and add visual separators between groups." },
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
          { type: "p", text: "Your documents are securely stored in the cloud via Cloudflare's global network. PDF compilation runs entirely in-browser via WebAssembly. Your document content stays on your device during editing and is saved to the cloud on each auto-save." },
          { type: "p", text: "The optional AI Agent (Sparkles icon) sends your current document blocks and chat message to a Cloudflare function, which forwards it to a cloud AI model to generate a response. Chat sessions are stored in the cloud so you can resume conversations. This feature is entirely optional. You can use every other part of Underleaf without ever opening it." },
          { type: "badges", items: ["Cloud storage", "No tracking", "Optional AI (opt-in)", "Auto-save"] },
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
          { type: "p", text: "The cover page is not a block — it lives in the Export dialog (Download ▸ Export PDF). Toggle it on to design the first page of your PDF with a live preview." },
          { type: "ul", items: [
            "Centered: large centered title with metadata below (default style)",
            "Minimal: left-aligned bold title with gray separator line and compact metadata",
            "Academic: college header with rule, structured fields, and custom lines",
          ]},
          { type: "p", text: "Fields: title, author, subject, date, college, registration number, and custom label/value lines. Cover fields are also available as {{title}}-style variables everywhere in the document." },
          { type: "p", text: "Tip: enable \"Enforce Mandatory Fields\" in Document settings to require a cover title and author before compiling." },
        ],
      },
      {
        heading: "Section",
        content: [
          { type: "badges", items: ["Plain", "Decorative"] },
          { type: "ul", items: [
            "Variants: Plain (standard Typst heading), Decorative (vertical accent bar, colored via the block's Accent Color, falling back to the document accent color, then indigo)",
            "Heading level: H1 through H6",
            "Alignment: left, center, or right",
          ]},
          { type: "p", text: "The body editor supports bold, italic, underline, inline code, bullet lists, ordered lists, blockquotes, code blocks, links, and headings. Tip: use consistent heading levels to get a useful auto-generated Table of Contents." },
        ],
      },
      {
        heading: "Code Block",
        content: [
          { type: "badges", items: ["Python", "JavaScript", "TypeScript", "Java", "C++", "Go", "Rust", "Bash", "SQL", "HTML", "CSS", "JSON", "YAML", "Markdown"] },
          { type: "p", text: "Fields: language (14 options), code editor." },
          { type: "p", text: "Syntax highlighting can be toggled globally in settings." },
        ],
      },
      {
        heading: "Image",
        content: [
          { type: "p", text: "Fields: image file (drag or pick), caption, alignment (left/center/right), width (25–100% slider), border radius (0–20pt)." },
          { type: "p", text: "Accepts JPEG, PNG, GIF, WebP, SVG, and HEIC (HEIC is converted to PNG in the browser). Max file size: 20 MB. Tip: drag image files directly onto the block list to add them. No Insert menu needed." },
        ],
      },
      {
        heading: "Math Equation",
        content: [
          { type: "p", text: "Fields: equation (LaTeX/Typst notation), display mode (block or inline), caption. Block mode centers the equation; inline mode flows with text." },
          { type: "p", text: "A live preview compiles 600ms after you stop typing and renders as a mini PDF. Check your notation before compiling the full document." },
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
          { type: "p", text: "Fields: number, question, solution." },
          { type: "ul", items: [
            "Standard: section heading \"Problem N\" with separated question and solution",
            "Compact: inline bold problem number with italic solution text",
            "Boxed: bordered container around the problem",
          ]},
          { type: "p", text: "The problem number is a manual field; set it yourself (defaults to 1)." },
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
        heading: "Definition",
        content: [
          { type: "p", text: "A term-definition pair for glossaries, terminology lists, and key concepts. Fields: term, definition (Markdown), variant (inline, card)." },
          { type: "ul", items: [
            "Inline: bold term followed by definition in the same line",
            "Card: boxed layout with term as heading",
          ]},
        ],
      },
      {
        heading: "Page Break",
        content: [
          { type: "p", text: "Forces a page break at the block's position. No configuration needed. Use to ensure sections or appendices start on a fresh page." },
        ],
      },
      {
        heading: "Callout",
        content: [
          { type: "badges", items: ["Info", "Warning", "Tip", "Danger", "Note"] },
          { type: "p", text: "A highlighted callout box for important information, warnings, tips, or notes. Content is written in Markdown." },
          { type: "ul", items: [
            "Info: blue accent (default) for general information",
            "Warning: amber accent for cautions and warnings",
            "Tip: green accent for helpful tips and suggestions",
            "Danger: red accent for critical warnings",
            "Note: gray accent for neutral notes",
          ]},
        ],
      },
      {
        heading: "Block Quote",
        content: [
          { type: "badges", items: ["Bordered", "Minimal"] },
          { type: "p", text: "A styled block quotation with optional citation. Fields: quote (Markdown), citation (optional plain text)." },
          { type: "ul", items: [
            "Bordered: left stroke border with muted background (default style)",
            "Minimal: soft background without border",
          ]},
          { type: "p", text: "The citation appears as an right-aligned attribution below the quote when provided." },
        ],
      },
      {
        heading: "Contact Header",
        content: [
          { type: "badges", items: ["Horizontal", "Stacked"] },
          { type: "p", text: "A resume header with name, title, email, phone, location, and linked profile URLs. Variants: Horizontal (inline) or Stacked (centered)." },
        ],
      },
      {
        heading: "Work Experience",
        content: [
          { type: "p", text: "A timeline entry with company, location, role, start/end dates (with a \"Present\" toggle), description (Markdown), bullet points, and technology tags." },
        ],
      },
      {
        heading: "Education",
        content: [
          { type: "p", text: "A degree entry with school, degree, field of study, start/end dates, GPA, honors, and relevant coursework." },
        ],
      },
      {
        heading: "Project",
        content: [
          { type: "p", text: "A portfolio project card with name, role, URL, start/end dates, description (Markdown), bullet points, and technology tags." },
        ],
      },
      {
        heading: "List",
        content: [
          { type: "p", text: "Full bullet or numbered lists with nested items (indent/outdent with the buttons or Tab/Shift+Tab) and a custom start number for ordered lists." },
        ],
      },
      {
        heading: "Footnote",
        content: [
          { type: "p", text: "Add a numbered footnote anywhere in your document. Content is written in Markdown and rendered at the bottom of the page." },
        ],
      },
      {
        heading: "Cross-Reference",
        content: [
          { type: "p", text: "Link to a figure, table, or section with automatic numbering. Set the target label (e.g. \"fig:my-image\") on the referenced block and the reference renders the correct number and link in the PDF. If the labeled block is deleted or renamed, the editor flags the dangling reference and the PDF won't compile until it's re-pointed or cleared." },
        ],
      },
      {
        heading: "Bibliography",
        content: [
          { type: "p", text: "A reference list with a customizable title and entries containing key, author, title, year, journal/publisher, volume, and URL. Rendered as an auto-formatted bibliography in the PDF. Keys must be unique — duplicate keys are auto-renamed in the PDF so every entry still renders. Author names support any Unicode characters." },
        ],
      },
      {
        heading: "Shape",
        content: [
          { type: "badges", items: ["Rectangle", "Circle", "Line"] },
          { type: "p", text: "Decorative shapes with adjustable width, height, fill color, stroke color, and stroke width." },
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
            { key: "Cmd+Alt+N", desc: "New draft" },
            { key: "Cmd+S", desc: "Save now" },
            { key: "Cmd+Z", desc: "Undo" },
            { key: "Cmd+Shift+Z", desc: "Redo (or Y)" },
            { key: "Cmd+Alt+Y", desc: "Open version history" },
            { key: "Cmd+Enter", desc: "Compile PDF (show preview)" },
            { key: "Cmd+Shift+Enter", desc: "Compile & download PDF" },
            { key: "Cmd+/", desc: "Open help center" },
          ]},
        ],
      },
      {
        heading: "Document Canvas",
        content: [
          { type: "kbd-list", items: [
            { key: "↑ / ↓", desc: "Move between blocks (when not typing)" },
            { key: "Alt+↑ / Alt+↓", desc: "Previous / next block (also while typing)" },
            { key: "Enter", desc: "At the end of a text block, create the next one" },
            { key: "Backspace", desc: "On an empty text block, remove it" },
            { key: "Escape", desc: "Collapse the active block back to its preview" },
          ]},
        ],
      },
      {
        heading: "Menubar (Desktop)",
        content: [
          { type: "kbd-list", items: [
            { key: "Cmd+Alt+N", desc: "New draft" },
            { key: "Cmd+S", desc: "Save" },
            { key: "Cmd+Z", desc: "Undo" },
            { key: "Cmd+Shift+Z", desc: "Redo" },
            { key: "Cmd+Enter", desc: "Compile PDF" },
            { key: "Cmd+Shift+Enter", desc: "Download PDF" },
            { key: "Cmd+Alt+Y", desc: "Version history" },
          ]},
        ],
      },
      {
        heading: "Rich Text Editor",
        content: [
          { type: "p", text: "These shortcuts work when editing Section or Appendix block content." },
          { type: "kbd-list", items: [
            { key: "Cmd+B", desc: "Bold" },
            { key: "Cmd+I", desc: "Italic" },
            { key: "Cmd+U", desc: "Underline" },
            { key: "Cmd+K", desc: "Insert link" },
            { key: "Cmd+Shift+7", desc: "Ordered list" },
            { key: "Cmd+Shift+8", desc: "Bullet list" },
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
          { type: "p", text: "Double-click any block's name in the sidebar to rename it. This is useful when you have multiple sections or code blocks. Giving them descriptive names keeps your document organized." },
        ],
      },
      {
        heading: "Drag Images from Your Computer",
        content: [
          { type: "p", text: "Drag image files (JPEG, PNG, GIF, WebP, SVG, HEIC) directly from your file explorer onto the block list. Multiple files can be dropped at once. Each becomes an Image block. Much faster than using the Insert menu." },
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
          { type: "p", text: "Click the ⋯ (ellipsis) next to the document title → \"Select blocks\" to enter selection mode. Checkboxes appear. Select multiple blocks to delete them all at once. Essential for reorganizing large documents." },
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
          { type: "p", text: "Hold Cmd (macOS) / Ctrl (Windows, Linux) and drag any toolbar button to reorder it. Open View → Quick Actions to show/hide individual buttons and add visual separators. Your layout is saved automatically." },
        ],
      },
      {
        heading: "Version History as Safety Net",
        content: [
          { type: "p", text: "Versions save automatically every 30 seconds and after every compile (up to 100 per draft). Press Cmd+Alt+Y (Ctrl+Alt+Y on Windows, Linux) anytime to see each version's timestamp, title, and block count. Click any version to restore your entire document." },
        ],
      },
      {
        heading: "Custom Label Prefixes",
        content: [
          { type: "p", text: "In Document settings, set separate prefixes for figures, tables, code, and equations, e.g. \"Fig.\" instead of \"Figure\". Each can be independently enabled or disabled. The prefix applies to all blocks of that type." },
        ],
      },
      {
        heading: "Accent Color for Theming",
        content: [
          { type: "p", text: "Set an accent color in Document settings → Appearance to theme your PDF headings, links, table strokes, and decorative section accents. Pick any hex color or choose from 22 preset swatches." },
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
          { type: "p", text: "Switch between recent drafts using the dropdown (chevron icon) next to the title. The menubar lists your 10 most recent drafts. Drafts save automatically when you switch." },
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
          { type: "p", text: "Underleaf (stylized in lowercase) is a document editor for students and professionals that transforms assignments into beautiful PDFs. It runs entirely in the browser with no installation required, and PDFs are compiled locally on your device." },
        ],
      },
      {
        heading: "Technology Stack",
        content: [
          { type: "p", text: "Built with React 19, TypeScript, Vite, and TanStack Router. PDF compilation uses Typst via WebAssembly (@myriaddreamin/typst-ts-web-compiler). The entire typesetting engine runs in your browser. Rich text editing uses TipTap. Charts are drawn with Chart.js. The desktop app adds native file dialogs." },
        ],
      },
      {
        heading: "Data Privacy",
        content: [
          { type: "p", text: "Your documents, images, and version history are stored securely in the cloud via Cloudflare R2 + D1. PDF compilation runs entirely in-browser via WebAssembly. Anonymous usage is logged (Sentry, PostHog, and Axiom) for reliability and product analytics; you can opt out of tracking from the cookie banner." },
          { type: "p", text: "The optional AI Agent (Sparkles icon) sends your current document blocks and chat messages to a Cloudflare function, which forwards them to a cloud AI model. Chat sessions are stored in the cloud for continuity. The AI feature is opt-in. No document data is sent anywhere unless you explicitly open and use it." },
          { type: "badges", items: ["Cloud storage", "Opt-out tracking", "Optional AI (opt-in)", "Local PDF compilation"] },
        ],
      },
    ],
  },
}
