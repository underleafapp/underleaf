export type ContentBlock =
  | { type: "p"; text: string }
  | { type: "ul"; items: string[] }
  | { type: "kbd-list"; items: { key: string; desc: string }[] }
  | { type: "badges"; items: string[] }
  | { type: "callout"; text: string; variant?: "tip" | "warning" | "info" }
  /** Terminal commands, shown monospaced. One command per line; lines starting with # are comments. */
  | { type: "code"; text: string }

export interface GuideSection {
  heading: string
  content: ContentBlock[]
}

export const guides = [
  {
    slug: "getting-started",
    title: "Getting Started",
    description: "Install the app, write your first document and print it as a PDF",
  },
  {
    slug: "ai-agents",
    title: "AI Agents",
    description: "Write with Claude, Codex, Antigravity or OpenCode, and use Underleaf from other AI apps",
  },
  {
    slug: "command-line",
    title: "Command Line and MCP",
    description: "The underleaf command, the MCP server, its tools and Underleaf Markdown",
  },
  {
    slug: "files-and-history",
    title: "Files and History",
    description: "Where documents live, version history, PDFs and moving files between computers",
  },
  {
    slug: "node-types",
    title: "Blocks",
    description: "Every kind of content a document can hold",
  },
  {
    slug: "keyboard-shortcuts",
    title: "Keyboard Shortcuts",
    description: "Shortcuts for formatting, blocks and the workspace",
  },
  {
    slug: "tips",
    title: "Tips & Troubleshooting",
    description: "Layout, agents, installs and common fixes",
  },
  {
    slug: "about",
    title: "About Underleaf",
    description: "How it works, where your data goes, and where to get help",
  },
]

export const guideContent: Record<string, { title: string; sections: GuideSection[] }> = {
  "getting-started": {
    title: "Getting Started",
    sections: [
      {
        heading: "What is Underleaf?",
        content: [
          { type: "p", text: "Underleaf is a free, open source document editor for Mac, Windows and Linux. You write on the page as it will print: papers, reports, resumes, invoices and anything else that has to look finished. Your own AI (Claude, Codex, Antigravity or OpenCode) can write and edit the document with you, and every page comes out ready to print as a PDF." },
          { type: "badges", items: ["The page is the PDF", "Your own AI agent", "Files on your computer", "Version history", "No account to write", "Free and open source"] },
        ],
      },
      {
        heading: "Install",
        content: [
          { type: "p", text: "Install the desktop app with one line in a terminal. The script downloads the latest release from GitHub, checks it against the release's checksums, installs the app (in ~/Applications on macOS, with a launcher entry on Linux, in the Start menu on Windows) and puts the underleaf command line in ~/.underleaf/bin. The app keeps itself up to date." },
          { type: "code", text: "# macOS and Linux\ncurl -fsSL https://underleaf.xyz/install.sh | sh\n# Windows (PowerShell)\npowershell -c \"irm https://underleaf.xyz/install.ps1 | iex\"" },
          { type: "p", text: "Only want Underleaf in your own agent, without the app? Install just the underleaf command line and its MCP server, then see the Command Line and MCP guide." },
          { type: "code", text: "# macOS and Linux\ncurl -fsSL https://underleaf.xyz/install-cli.sh | sh\n# Windows (PowerShell)\npowershell -c \"irm https://underleaf.xyz/install-cli.ps1 | iex\"" },
          { type: "p", text: "Every release is also on GitHub at github.com/underleafapp/underleaf/releases. On macOS, prefer the install script: a copy downloaded with a web browser is quarantined by macOS because the app is not notarized." },
        ],
      },
      {
        heading: "Your first document",
        content: [
          { type: "ul", items: [
            "Open Underleaf. The first time, it asks your name, a light or dark look, and which AI agents to set up",
            "Press New at the top right for a blank document, a template, a draft written by Chipi (attach source files, and add a length or audience if you like) or a file to import. Double-click a document to open it",
            "Use + in the bottom toolbar to search or drag blocks onto the page, or click Ask Chipi to describe a change. Type / to insert a block: headings, tables, equations, charts, diagrams, code, citations and more",
            "Markdown works as you type or paste it: # for a heading, - for a list, $x^2$ for math",
            "Select text and choose Ask Chipi to improve, shorten or rewrite it. Chipi's changes are marked on the page, and the bar at the bottom steps through them to keep or undo each one. To leave a private comment on a passage, choose More options and Comment (or press ⌘⌥M / Ctrl+Alt+M). Check Send to Chipi or start with @Chipi to ask your agent about that passage. Comments are excluded from exports and shared copies",
            "The sidebar has Chipi, Format and History tabs. Format shows the settings of the block you clicked and, under them, the whole document's: typeface, size, spacing, color, headings, paper, margins, header and footer. The word count is in the window's bottom corner",
            "Export prints the PDF. What you see on the page is exactly what prints",
          ] },
        ],
      },
      {
        heading: "Saving",
        content: [
          { type: "p", text: "There is no Save button to remember. Changes are written to the document's file a moment after you type. Routine saves are grouped in version history. If an agent, git or another editor changes the file, the open window shows the change." },
          { type: "kbd-list", items: [
            { key: "Cmd+S", desc: "Save now" },
            { key: "Cmd+Alt+K", desc: "Add or edit a link on the selected text" },
            { key: "Cmd+Z", desc: "Undo" },
            { key: "Cmd+Shift+Z", desc: "Redo" },
          ] },
        ],
      },
      {
        heading: "Try it in your browser",
        content: [
          { type: "p", text: "underleaf.xyz/write is the same editor in a web browser, with one draft kept in your browser's storage. Two tabs with the draft open keep each other's changes. It has no AI agent and no PDF export: those are part of the desktop app." },
        ],
      },
    ],
  },
  "ai-agents": {
    title: "AI Agents",
    sections: [
      {
        heading: "Bring your own AI",
        content: [
          { type: "p", text: "Underleaf has no AI service of its own. It runs Claude, Codex, Antigravity or OpenCode on your computer. The welcome flow and Settings → AI can install an assistant and open its sign-in when needed. Some OpenCode models work without a sign-in." },
          { type: "badges", items: ["Claude", "Codex", "Antigravity", "OpenCode"] },
        ],
      },
      {
        heading: "The Chipi tab",
        content: [
          { type: "p", text: "The sidebar's Chipi tab is a chat with your assistant about the open document. Pick the assistant, its model and its thinking level in the composer. Ask for a section, a figure, a table, a whole first draft or a review, and watch its edits land on the page as it makes them. Select text first to have it change only that text." },
          { type: "ul", items: [
            "Review the changes in the bar at the bottom of the page: step through them, keep or undo each one, or all at once. Undo leaves alone what you have edited since",
            "Answers link to the blocks they talk about; click a link to jump to the block",
            "Attach files with the + menu, by pasting or by dropping them in: images, PDF, Word and text files up to 25 MB, saved in the document's <name>.assets/attachments folder",
            "Add a folder as a source and the agent can list, search and read the files in it when a request needs them",
          ] },
        ],
      },
      {
        heading: "Commands",
        content: [
          { type: "p", text: "Underleaf's command tool runs commands in the document's folder, for example to put real output into a terminal block. Ask first (the default) waits for your approval; Turbo runs commands without asking. This setting applies to Underleaf's command tool. Codex also has its own read-only shell." },
        ],
      },
      {
        heading: "Inline AI and find by meaning",
        content: [
          { type: "p", text: "Select text or a block to rewrite it, fix grammar, summarize, make it more formal, or draft a table, chart, equation or Mermaid diagram. The Find bar's sparkle button finds passages by meaning instead of by exact words. Both use the assistant picked in the Chipi tab." },
        ],
      },
      {
        heading: "Use Underleaf in other AI apps",
        content: [
          { type: "p", text: "Settings, AI, Underleaf in other apps has a prompt to paste into any agent that can run commands or edit its own settings, such as Claude Code, Claude with Cowork, Codex or Cursor. The agent adds Underleaf's MCP server the way its own app does, then asks you to restart it. After that it can read and edit the documents in your Underleaf library, even while Underleaf is closed." },
          { type: "p", text: "For ChatGPT Work on desktop, choose ChatGPT Work to copy the command and each argument separately. After setup, start a new chat and ask “List my Underleaf documents.”" },
        ],
      },
    ],
  },
  "command-line": {
    title: "Command Line and MCP",
    sections: [
      {
        heading: "The underleaf command",
        content: [
          { type: "p", text: "The install script (or install-cli.sh, which installs only the command line) puts the underleaf command in ~/.underleaf/bin (on Windows %USERPROFILE%\\.underleaf\\bin) and adds it to your PATH; open a new terminal afterwards. It works on .underleaf files without the app open. Paths are relative to --root, which defaults to the current folder." },
          { type: "code", text: "underleaf mcp serve --root ~/Documents\nunderleaf read paper.underleaf --compact\nunderleaf check paper.underleaf\nunderleaf export paper.underleaf --out paper.pdf\nunderleaf open paper.underleaf\nunderleaf tool underleaf_read '{\"action\":\"reference\"}'\nunderleaf version" },
          { type: "ul", items: [
            "mcp serve: serve the Underleaf MCP server over stdin and stdout. It reads and writes only inside --root",
            "read: print a document; --compact or --format markdown prints a JSON metadata line followed by Underleaf Markdown with block IDs",
            "check: report broken references, unknown citations and invalid blocks without changing anything",
            "export: print the document as a PDF, exactly as Export in the app does (the same pages, printed by the app's Chromium without opening a window). --out names the file; it defaults to the document's name with .pdf, beside it. On a computer with only the command line, the first export downloads the app once (about 140 MB) into the cache folder",
            "open: serve the full editor for the document at a local address (http://127.0.0.1:…, printed with a key) that any browser can open, including the browser built into Claude, ChatGPT or Codex. Edits there are saved to the file, and changes made to the file meanwhile (by an agent, git or the app) show at once. It keeps running until you press Ctrl+C; --browser also opens it in your default browser, --port picks the port. Agents connected over MCP get the same address from underleaf_document open",
            "tool: call any MCP tool once with a JSON input (or - to read it from stdin) and print the result",
          ] },
          { type: "p", text: "A command exits with status 1 when it fails. Errors from read, check and tool are JSON. check exits with status 2 when the document has errors." },
        ],
      },
      {
        heading: "Add the MCP server to an agent",
        content: [
          { type: "p", text: "The quickest way is the setup prompt in the app's Settings, AI, or the one on underleaf.xyz: paste it into your agent and it registers the server itself. By hand, register a stdio server named underleaf whose command is underleaf with the arguments mcp serve --root and the folder that holds your documents. The app's own library is ~/Library/Application Support/Underleaf/Documents on macOS, %APPDATA%\\Underleaf\\Documents on Windows and ~/.local/share/Underleaf/Documents on Linux; any other folder works too." },
          { type: "code", text: "# Claude Code\nclaude mcp add --scope user underleaf -- underleaf mcp serve --root ~/Documents\n# Codex\ncodex mcp add underleaf -- underleaf mcp serve --root ~/Documents" },
          { type: "p", text: "Apps configured with a JSON file (the Claude desktop app's claude_desktop_config.json, Cursor's ~/.cursor/mcp.json) take one entry under mcpServers:" },
          { type: "code", text: "{\n  \"mcpServers\": {\n    \"underleaf\": {\n      \"command\": \"underleaf\",\n      \"args\": [\"mcp\", \"serve\", \"--root\", \"/Users/you/Documents\"]\n    }\n  }\n}" },
          { type: "p", text: "In the ChatGPT desktop app, open Settings, MCP servers, Add server, name it underleaf, choose STDIO, enter the command ~/.underleaf/bin/underleaf (spelled out in full) with the arguments mcp serve --root and your documents folder, save and choose Restart. ChatGPT in a web browser cannot start programs on your computer, so it cannot use Underleaf." },
          { type: "p", text: "Use the full path to underleaf (for example ~/.underleaf/bin/underleaf, spelled out) if the app does not start servers with your shell's PATH. Restart the agent so the tools load." },
        ],
      },
      {
        heading: "MCP tools",
        content: [
          { type: "ul", items: [
            "underleaf_read: read-only. Capabilities, list and read documents (Markdown with block IDs by default), check, history, assets and templates",
            "Use the underleaf_read editor_context action for text highlighted in an editor opened through this MCP connection. In your agent's chat, ask “Explain the selected text.” If more than one document has a highlight, name the document in chat.",
            "underleaf_document: create a document from Markdown (open=true for a live draft), open an existing file, manage files and personal templates, export a PDF or manage share links",
            "underleaf_apply: change a document in one all-or-nothing batch of operations (replaceText, insertMarkdown, replaceWithMarkdown, updatePublishing and more), checked against the revision you last read. Use comment for notes and replies or suggest_change for a proposed edit. These review actions take a target without a revision",
            "underleaf_asset: add, replace, save and remove images and other media",
            "underleaf_history: undo, restore any version, or name a checkpoint",
          ] },
          { type: "p", text: "For live editing and review, read underleaf://guide/workspace. Three more guides are available as resources. underleaf://guide/academic (writing), underleaf://guide/visuals (charts, graphs, drawings, Mermaid) and underleaf://guide/operations (targets, revisions and every operation). The same guides are published as Markdown at underleaf.xyz/docs/authoring.md, underleaf.xyz/docs/visuals.md and underleaf.xyz/docs/operations.md." },
        ],
      },
      {
        heading: "Underleaf Markdown",
        content: [
          { type: "p", text: "Agents read and write documents as Underleaf Markdown, and the editor accepts the same Markdown when you paste. It is GitHub Markdown plus: YAML front matter for the title block (title, subtitle, author, date, abstract, keywords), $inline$ and $$display$$ math, {#id} labels and bare @id cross-references, [@key] citations with a ```bibtex fence, ::: {.callout}, {.theorem}, {.lemma}, {.proof} and {.columns} divs, and ```chart, ```plot, ```mermaid, ```drawing and ```terminal fences. Any other block travels as a ```underleaf fence holding its JSON." },
        ],
      },
    ],
  },
  "files-and-history": {
    title: "Files and History",
    sections: [
      {
        heading: "Documents are files",
        content: [
          { type: "p", text: "Each document is one .underleaf file (JSON). For paper.underleaf, its images and attachments are kept in paper.assets and its version history in .paper.underleaf.history, both beside the file. The home screen lists your library, and opening a .underleaf file from Finder, Explorer or a file manager opens it where it is." },
        ],
      },
      {
        heading: "Version history",
        content: [
          { type: "p", text: "Routine editor saves are grouped into 10-minute sessions. Changes made outside Underleaf are recorded before the next write. Once history exceeds 1,000 entries, Underleaf removes older unnamed versions while keeping the original and named checkpoints. Open the sidebar's History tab to inspect a version and see what changed. Restore brings it back as a new version, and Done returns to the document." },
        ],
      },
      {
        heading: "Exporting a document",
        content: [
          { type: "p", text: "Choose Word (.docx) in Export to download an editable file for Microsoft Word or Google Docs. You can also download Markdown, HTML or plain text." },
          { type: "p", text: "Export prints the document as a PDF on your computer. The editor lays out the pages exactly as print does, so the PDF matches the screen: page breaks, headers and footers, numbering and all. Cmd+Shift+E opens the export too. Cmd+P opens your computer's print dialog with the same pages." },
          { type: "p", text: "Agents make the same PDF without the editor: underleaf export paper.underleaf on the command line, or the MCP tool underleaf_document with the action export_pdf. Neither opens a window, and the app can stay open meanwhile." },
        ],
      },
      {
        heading: "Importing Word and Markdown",
        content: [
          { type: "p", text: "Choose Import on the home screen or in the File menu, or drop a file on the home screen. A Word document (.docx) keeps its headings, lists, tables, pictures, links, footnotes and equations; its fonts and colors give way to the document's own look. A Markdown file brings the pictures beside it. Import makes a copy, so the original file is not changed." },
        ],
      },
      {
        heading: "Finding a document",
        content: [
          { type: "p", text: "The home screen's search looks in titles and in the text of every document, and shows the words around a match. Recents has your latest documents and All Documents has every one." },
        ],
      },
      {
        heading: "Moving to another computer",
        content: [
          { type: "p", text: "Export can also save a .uleaf file: the document with its images in one file. Open it in Underleaf on another computer, or import it from the home screen, which also takes Word (.docx) and Markdown files. To move the original, copy the .underleaf file and its .assets folder together. Copy the hidden history folder too if you want to keep its versions." },
        ],
      },
    ],
  },
  "node-types": {
    title: "Blocks",
    sections: [
      {
        heading: "Text and structure",
        content: [
          { type: "p", text: "Paragraphs, six heading levels, quotes, bulleted, numbered and to-do lists, toggles, side-by-side columns, dividers and page breaks. Text can be bold, italic, underlined, struck through, highlighted, coloured, inline code, subscript or superscript, and can hold links and dates." },
          { type: "badges", items: ["Paragraph", "Heading", "Quote", "Lists", "Toggle", "Columns", "Divider", "Page break"] },
        ],
      },
      {
        heading: "Academic writing",
        content: [
          { type: "p", text: "Display and inline equations, theorems, lemmas, definitions and proofs, footnotes, a table of contents, cross-references to headings, figures, tables and equations, and citations backed by a BibTeX bibliography in your choice of style. A cover page and a title block with authors, affiliations, abstract and keywords. Headings can be numbered (1, 1.1, 1.1.1) or left plain from the Format tab." },
          { type: "badges", items: ["Equation", "Theorem", "Footnote", "Table of contents", "Cross-reference", "Citation", "Bibliography", "Cover page", "Title block"] },
        ],
      },
      {
        heading: "Figures and data",
        content: [
          { type: "p", text: "Images, tables, code blocks with syntax highlighting, callouts, Mermaid diagrams, shape drawings, function graphs, terminal windows and charts. Charts come as bar, line, area, scatter, pie and donut charts, among others, and are edited as data rather than pictures." },
          { type: "badges", items: ["Image", "Table", "Code", "Callout", "Mermaid", "Drawing", "Graph", "Terminal", "Chart"] },
        ],
      },
      {
        heading: "Page blocks",
        content: [
          { type: "p", text: "Whole-page and record blocks for documents that are not essays: a resume, an invoice with totals worked out, key figures, a timeline, a memo header and signature lines. Click their text to edit it on the page; their layout and options are in the Format tab." },
          { type: "badges", items: ["Resume", "Invoice", "Key figures", "Timeline", "Memo", "Signatures"] },
        ],
      },
      {
        heading: "Block IDs",
        content: [
          { type: "p", text: "Every block has a stable ID. Agents use it to point at the exact block to change, so an edit stays targeted even while other content moves around it. You never need to type IDs yourself; refer to content by its heading or a short description and your agent finds the block." },
        ],
      },
    ],
  },
  "keyboard-shortcuts": {
    title: "Keyboard Shortcuts",
    sections: [
      {
        heading: "Workspace",
        content: [
          { type: "kbd-list", items: [
            { key: "Cmd+K", desc: "Open the command menu (Cmd+Shift+K works too)" },
            { key: "Cmd+S", desc: "Save now" },
            { key: "Cmd+Alt+D", desc: "Cycle light, dark and system theme" },
            { key: "Escape", desc: "Close the open menu, popover or dialog" },
            { key: "Cmd+N", desc: "New document" },
            { key: "Cmd+O", desc: "Open the document library" },
            { key: "Cmd+W", desc: "Close the window" },
            { key: "Cmd+,", desc: "Settings" },
            { key: "Cmd+F", desc: "Find in the document (Cmd+G next, Cmd+Shift+G previous, Cmd+Alt+F find and replace)" },
            { key: "Cmd+P", desc: "Print" },
            { key: "Cmd+Shift+E", desc: "Export document" },
            { key: "Cmd+=", desc: "Zoom in (Cmd+- zooms out, Cmd+0 fits the page to the window)" },
            { key: "Cmd+Alt+P", desc: "Show or hide the sidebar" },
            { key: "F6", desc: "Move between the header, the page, the editing toolbar and the sidebar (Shift+F6 goes back). In the page Tab indents, so this is how to leave the text by keyboard" },
            { key: "Escape, then Tab", desc: "Leave the text for the next control (Shift+Tab for the one before)" },
            { key: "F10", desc: "Open the app menu on Windows and Linux (Alt works too)" },
            { key: "Cmd+Q", desc: "Quit" },
          ] },
        ],
      },
      {
        heading: "Blocks",
        content: [
          { type: "kbd-list", items: [
            { key: "/", desc: "Insert a block" },
            { key: "Cmd+D", desc: "Duplicate the selected blocks" },
            { key: "Alt+Shift+Up", desc: "Move the block up" },
            { key: "Alt+Shift+Down", desc: "Move the block down" },
            { key: "Cmd+Alt+1", desc: "Heading 1 (Cmd+Alt+2 to Cmd+Alt+6 for the other levels)" },
            { key: "Cmd+Alt+8", desc: "Code block" },
            { key: "Cmd+Shift+.", desc: "Quote" },
            { key: "Cmd+Enter", desc: "Start a new page at the cursor (inside a table, code block or callout: continue below it)" },
            { key: "Cmd+Shift+Enter", desc: "Start a new paragraph before the current block" },
          ] },
        ],
      },
      {
        heading: "Formatting",
        content: [
          { type: "kbd-list", items: [
            { key: "Cmd+B", desc: "Bold" },
            { key: "Cmd+I", desc: "Italic" },
            { key: "Cmd+U", desc: "Underline" },
            { key: "Cmd+Shift+M", desc: "Strikethrough" },
            { key: "Cmd+E", desc: "Inline code" },
            { key: "Cmd+Shift+H", desc: "Highlight" },
            { key: "Cmd+Shift+,", desc: "Subscript" },
            { key: "Cmd+Shift+.", desc: "Superscript" },
            { key: "Cmd+Z", desc: "Undo" },
            { key: "Cmd+Shift+Z", desc: "Redo" },
          ] },
          { type: "callout", variant: "info", text: "On Windows and Linux, use Ctrl in place of Cmd." },
        ],
      },
    ],
  },
  tips: {
    title: "Tips & Troubleshooting",
    sections: [
      {
        heading: "Keep documents organized",
        content: [
          { type: "ul", items: [
            "Use headings in order (no jumping from level 1 to level 3) for a clean outline and table of contents",
            "Use the outline beside the page to jump around a long document",
            "Change the look in the Format tab rather than by hand, so every page stays consistent",
          ] },
        ],
      },
      {
        heading: "My agent does not see Underleaf",
        content: [
          { type: "p", text: "In the app, check Settings, AI: the assistant must be installed, signed in and switched on. For another app, paste the setup prompt from Underleaf in other apps there, then restart that app. If you added the server by hand, run underleaf check on a document from a terminal to make sure the command works, and give the app the full path to underleaf." },
        ],
      },
      {
        heading: "The underleaf command is not found",
        content: [
          { type: "p", text: "Open a new terminal so the PATH change from the installer applies, or run ~/.underleaf/bin/underleaf directly." },
        ],
      },
      {
        heading: "macOS blocks the app",
        content: [
          { type: "p", text: "Install with the install script; the app then updates itself. A copy downloaded with a web browser is quarantined by macOS, so do not download the app by hand." },
        ],
      },
      {
        heading: "Unsupported old files",
        content: [
          { type: "callout", variant: "warning", text: "Documents in the old block format from early versions of Underleaf are not converted and cannot be opened. Paste their text as Markdown into a new document instead." },
        ],
      },
    ],
  },
  about: {
    title: "About Underleaf",
    sections: [
      {
        heading: "How it works",
        content: [
          { type: "p", text: "Documents are stored as structured JSON, not as markup. The editor is built on Plate and React and runs in Electron; files, history, agents and the MCP server are Rust. Math is typeset with KaTeX, and Chromium prints the pages the editor lays out, so the PDF is the page you see." },
          { type: "badges", items: ["Plate", "Electron", "Rust", "KaTeX", "MCP"] },
        ],
      },
      {
        heading: "Your data",
        content: [
          { type: "ul", items: [
            "Your files stay on your computer, and writing needs no account. Only a share link, which needs a Google sign-in, uploads a copy of that document to underleaf.xyz",
            "Each account can share up to 10 documents at a time, with a limit of 25 MiB per copy including pictures. Updating an existing link uses the same slot. Turn off a link in Settings → Account to free a slot",
            "When you use AI, prompts and the material your assistant reads can go to its provider",
            "In the app, switch off usage analytics in Settings → General. The website's PostHog analytics respect your browser's Do Not Track setting",
          ] },
          { type: "p", text: "The Privacy Policy has the full details." },
        ],
      },
      {
        heading: "Help and feedback",
        content: [
          { type: "p", text: "Search these guides from the Help Center. To report a problem or ask a question, open an issue at github.com/underleafapp/underleaf. Underleaf is free software under the GPL." },
        ],
      },
    ],
  },
}
