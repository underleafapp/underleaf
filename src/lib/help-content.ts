export type ContentBlock =
  | { type: "p"; text: string }
  | { type: "ul"; items: string[] }
  | { type: "kbd-list"; items: { key: string; desc: string }[] }
  | { type: "badges"; items: string[] }
  | { type: "separator" }
  | { type: "callout"; text: string; variant?: "tip" | "warning" | "info" }
  | { type: "shortcut-table"; shortcuts: { keys: string; action: string; context?: string }[] }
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
    description: "Write your first document, in the browser or on your computer",
  },
  {
    slug: "command-line",
    title: "Command Line and Agents",
    description: "Install the CLI, connect your agent, and every command you need",
  },
  {
    slug: "cloud-and-sharing",
    title: "Cloud, Sharing and History",
    description: "Sync, invite teammates, permissions, live editing and version history",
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
    description: "Imports, exports, render errors and common fixes",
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
          { type: "p", text: "Underleaf is a document editor for writing papers, reports, resumes and other documents that need to look finished. You write with structured blocks (headings, tables, equations, charts, drawings, citations) and Underleaf lays them out as a print-ready PDF. Your agent can work on the same document through the Underleaf CLI and MCP server, using blocks instead of hand-written markup, so edits are faster and cheaper than with LaTeX." },
          { type: "badges", items: ["Structured blocks", "Print-ready PDF", "Works offline", "Agent-native", "Teammates and history"] },
        ],
      },
      {
        heading: "Two ways to use Underleaf",
        content: [
          { type: "ul", items: [
            "On your computer (local): install the free underleaf command. Documents are .underleaf files in your folders. You edit them in the same editor, served from your own machine, or let your agent edit them. No account, no network, nothing leaves your computer.",
            "In the cloud (underleaf.xyz): sign in with Google. Documents sync across your devices, and you can share them with teammates, edit together live, use inline AI and publish templates.",
          ] },
          { type: "p", text: "The two are separate. Copy a local file to the cloud with underleaf push, and a cloud document to a file with underleaf pull. Nothing stays linked after a copy." },
        ],
      },
      {
        heading: "Quick start on your computer",
        content: [
          { type: "p", text: "Install the CLI, then open a new document in the local editor. Install details and every command are in the Command Line and Agents guide." },
          { type: "code", text: "curl -fsSL https://underleaf.xyz/install.sh | sh\nunderleaf documents create --root ~/Documents --title \"My report\"\nunderleaf open --root ~/Documents --target \"file:<returned file name>.underleaf\"" },
          { type: "p", text: "The editor opens in your browser at a 127.0.0.1 address. Every change is written to the file as you type. Press Ctrl+C in the terminal when you are done." },
        ],
      },
      {
        heading: "Quick start in the browser",
        content: [
          { type: "ul", items: [
            "Sign in at underleaf.xyz and create a document with New Document, or start from a template",
            "Type / to insert a block, or use the hover toolbar beside any block to move, duplicate or convert it",
            "Open document settings to pick a page template, paper size, margins, fonts and heading numbering",
            "The editor shows the document as it will print; Export saves a PDF or an Underleaf file",
          ] },
        ],
      },
      {
        heading: "Saving",
        content: [
          { type: "p", text: "Documents save automatically a moment after you stop typing, in the cloud and in the local editor. Every save becomes a version you can go back to; see Cloud, Sharing and History." },
          { type: "kbd-list", items: [
            { key: "Cmd+S", desc: "Save now" },
            { key: "Cmd+Z", desc: "Undo" },
            { key: "Cmd+Shift+Z", desc: "Redo" },
          ] },
        ],
      },
      {
        heading: "Working with your agent",
        content: [
          { type: "p", text: "Underleaf does not have its own chat assistant. Instead, your coding agent (Claude, Codex or any MCP client) edits documents through the Underleaf CLI and MCP server. Run underleaf setup once after installing and restart your agent. Ask it to write or change a document and its edits appear live in any editor that has the document open." },
          { type: "callout", variant: "tip", text: "The landing page has a prompt you can paste into your agent. It installs Underleaf and connects the agent for you." },
        ],
      },
    ],
  },
  "command-line": {
    title: "Command Line and Agents",
    sections: [
      {
        heading: "Install",
        content: [
          { type: "p", text: "The underleaf command is one self-contained program. It includes the editor, fonts and the MCP server, so you do not need Node, LaTeX or an account to use it. PDFs are printed by a Chromium-based browser: Chrome or Edge if installed, otherwise a headless Chromium it downloads the first time." },
          { type: "code", text: "# macOS and Linux\ncurl -fsSL https://underleaf.xyz/install.sh | sh\n# Windows (PowerShell)\npowershell -c \"irm https://underleaf.xyz/install.ps1 | iex\"\n# Any platform with Node 18 or later\nnpm install -g underleaf && underleaf setup" },
          { type: "p", text: "The install script downloads the package for your platform from npm, checks its checksum, puts it in ~/.underleaf/bin (on Windows %USERPROFILE%\\.underleaf\\bin), adds that folder to your PATH and runs underleaf setup. Open a new terminal afterwards so the PATH change applies." },
          { type: "ul", items: [
            "UNDERLEAF_VERSION installs a specific version",
            "UNDERLEAF_INSTALL_DIR installs somewhere else",
            "UNDERLEAF_NO_MODIFY_PATH=1 leaves your PATH alone",
            "UNDERLEAF_NO_SETUP=1 skips connecting agents",
          ] },
        ],
      },
      {
        heading: "Connect your agent",
        content: [
          { type: "p", text: "underleaf setup finds Claude and Codex on your PATH, registers the Underleaf MCP server with each one for every folder, and installs the Underleaf skill. Restart the agent afterwards. Run setup again if you install another agent later." },
          { type: "code", text: "underleaf setup\nunderleaf connect claude --check\nunderleaf connect codex --root ~/Documents\nunderleaf connect claude --remove" },
          { type: "p", text: "Any other MCP client can start the server itself over stdio. The --root folder is the only place the server reads and writes local files." },
          { type: "code", text: "underleaf mcp serve --root ~/Documents" },
          { type: "callout", variant: "info", text: "Your agent decides when to ask before a write. Underleaf marks its read tools as read-only, so clients that prompt on writes never prompt for reads." },
        ],
      },
      {
        heading: "Open a document in the editor",
        content: [
          { type: "p", text: "underleaf open serves the full editor from your computer for one local file and opens it in your browser. Edits are written to the file as you type, and changes made to the file from outside (by your agent or another command) show up in the editor live. Images you add are saved in a <name>.assets folder beside the file." },
          { type: "code", text: "underleaf open --root ./project --target \"file:report.underleaf\"\nunderleaf open --target cloud:default/<document-id>" },
          { type: "p", text: "Opening a cloud document prints its underleaf.xyz link instead. --no-launch prints the address without opening a browser. Press Ctrl+C to stop; the file keeps its last saved content." },
        ],
      },
      {
        heading: "Targets, roots and the --json flag",
        content: [
          { type: "ul", items: [
            "Every command that works on a document takes an explicit --target: file:<path> for a local file, or cloud:<profile>/<id> for a cloud document",
            "--root is the folder local paths are resolved from. Files outside it are refused",
            "--json prints one machine-readable result on stdout; progress and warnings go to stderr",
            "Writes are checked against what you last read: pass --file-digest for local files, or --expect-revision and --expect-version for cloud documents, all from the last document read. A stale value returns a conflict instead of overwriting newer work",
            "--operation-id names a write so a retry after a network failure is not applied twice. Reuse it only for the same request",
          ] },
        ],
      },
      {
        heading: "Create, read and write",
        content: [
          { type: "code", text: "underleaf documents create --root ./project --title \"Report\"\nunderleaf documents list --root ./project\nunderleaf document read --root ./project --target \"file:report.underleaf\" --format compact\nunderleaf document write --root ./project --target \"file:report.underleaf\" --markdown section.md --after <block-id> --file-digest <digest> --operation-id <id>\nunderleaf document apply --root ./project --target \"file:report.underleaf\" --operations ops.json --file-digest <digest> --operation-id <id>\nunderleaf check --root ./project --target \"file:report.underleaf\"" },
          { type: "p", text: "--format compact reads the document as Underleaf Markdown, with a {#id} after every block. document write inserts Markdown at the end, --after or --before a block, or --replace a run of blocks. The Markdown supports GitHub tables, $math$, [@key] citations, @id cross-references, ```bibtex bibliographies, ```chart, ```drawing and ```mermaid fences, and ```underleaf fences holding any other block as JSON. underleaf guide markdown in a terminal has the full reference. document apply takes a JSON list of native operations; underleaf capabilities and underleaf schemas get --node-type <type> describe them. check reports broken references, citations and invalid blocks without writing anything." },
          { type: "code", text: "underleaf documents rename --target \"file:report.underleaf\" --title \"Final report\" --file-digest <digest>\nunderleaf documents duplicate --target \"file:report.underleaf\" --file-digest <digest>\nunderleaf documents trash --target cloud:default/<id> --expect-revision <r> --expect-version <v>\nunderleaf documents delete --target cloud:default/<id> --force --expect-revision <r> --expect-version <v>" },
        ],
      },
      {
        heading: "Page setup, variables and templates",
        content: [
          { type: "code", text: "underleaf publishing get --target \"file:report.underleaf\"\nunderleaf publishing set --target \"file:report.underleaf\" --publishing settings.json --file-digest <digest> --operation-id <id>\nunderleaf variables set --target \"file:report.underleaf\" --variables vars.json --file-digest <digest> --operation-id <id>\nunderleaf fonts list\nunderleaf templates list\nunderleaf templates apply --target \"file:report.underleaf\" --template-id <id> --file-digest <digest> --operation-id <id>" },
          { type: "p", text: "There are no styles to apply: the look is part of the publishing settings, the same ones the editor's Document tab shows. Publishing settings cover the look (accent, fonts, headings, tables), and paper size, margins, fonts, page numbers and heading numbering (set headingNumbering to none to turn numbers off). Templates saved locally use the profile local; marketplace templates need an account." },
        ],
      },
      {
        heading: "Images and references",
        content: [
          { type: "code", text: "underleaf assets add --target \"file:report.underleaf\" --source figure.png --node-id <image-block-id> --file-digest <digest> --operation-id <id>\nunderleaf assets list --target \"file:report.underleaf\"\nunderleaf assets read --target \"file:report.underleaf\" --asset-id <id> --out figure.png\nunderleaf bibliography import --target \"file:report.underleaf\" --bibtex refs.bib --file-digest <digest> --operation-id <id>" },
          { type: "p", text: "bibliography import adds BibTeX entries to the document's bibliography (it creates one in IEEE style if there is none). Existing keys are kept unless you pass --on-conflict replace." },
        ],
      },
      {
        heading: "Render, preview and export",
        content: [
          { type: "code", text: "underleaf render --target \"file:report.underleaf\" --format pdf --out report.pdf\nunderleaf render --target \"file:report.underleaf\" --watch\nunderleaf preview --target \"file:report.underleaf\" --pages 1 --out page-1.png\nunderleaf preview --target \"file:report.underleaf\" --watch" },
          { type: "p", text: "Documents render to PDF, and preview makes PNG images of pages, offline with no limits. render --watch rewrites report.pdf whenever the file changes. preview --watch serves a live page preview on localhost (port 4729 by default, --port to change it). Without --out or --wait, a render returns a job ID; follow it with jobs status, jobs cancel and jobs artifact." },
          { type: "callout", variant: "info", text: "Mermaid diagrams need a Chromium-based browser for text layout. Underleaf uses Chrome or Edge if installed, and otherwise downloads a headless Chromium (about 200 MB) the first time a diagram renders." },
        ],
      },
      {
        heading: "Import PDF, Word, Markdown and HTML",
        content: [
          { type: "code", text: "underleaf import start --root ./project --source paper.pdf --create-path ./project/paper.underleaf\nunderleaf import read --review-id <id>\nunderleaf import commit --review-id <id> --source-digest <digest> --operation-id <id> --create-path ./project/paper.underleaf" },
          { type: "p", text: "An import first produces a review you can read, then commit in full or in part with --selected-items. PDF text extraction and English OCR run on your computer." },
        ],
      },
      {
        heading: "Local history and undo",
        content: [
          { type: "p", text: "Every write to a local file is recorded in a hidden .<name>.history folder beside it, including saves from the local editor. A change made to the file outside Underleaf is recorded before the next write, so it is never lost." },
          { type: "code", text: "underleaf history list --target \"file:report.underleaf\"\nunderleaf history diff --target \"file:report.underleaf\" --from-snapshot <a> --to-snapshot <b>\nunderleaf history snapshot --target \"file:report.underleaf\" --reason \"Before rewrite\" --file-digest <digest> --operation-id <id>\nunderleaf history restore --target \"file:report.underleaf\" --snapshot-id <id> --file-digest <digest> --operation-id <id>\nunderleaf document undo --target \"file:report.underleaf\" --steps 1 --file-digest <digest> --operation-id <id>" },
          { type: "p", text: "Restoring and undoing are ordinary writes, so they become versions themselves and can be undone too." },
        ],
      },
      {
        heading: "Cloud from the command line",
        content: [
          { type: "code", text: "underleaf auth login\nunderleaf auth status\nunderleaf documents list --profile default\nunderleaf push --root ./project --local-target \"file:report.underleaf\" --profile default\nunderleaf pull --root ./project --cloud-target cloud:default/<id> --out report.underleaf\nunderleaf account overview --profile default\nunderleaf auth logout" },
          { type: "p", text: "auth login shows a link to approve the connection in your browser. The CLI and MCP server share the credential, which is kept in your operating system's keychain. A profile is one signed-in account; default is used unless you pass --profile, and profiles use changes the default. push creates a new cloud document from a file, pull writes a cloud document to a new file. Revoke a connection any time in Settings, Agent connections, on underleaf.xyz." },
        ],
      },
      {
        heading: "Update, check and remove",
        content: [
          { type: "code", text: "underleaf update\nunderleaf update --check\nunderleaf version\nunderleaf doctor" },
          { type: "p", text: "update installs the latest version the same way you installed it, then refreshes the installed agent skills. Interactive commands mention a new version at most once a day; set UNDERLEAF_NO_UPDATE_CHECK=1 to turn that off. doctor reports what this installation can do and which accounts are signed in. To uninstall, run underleaf connect claude --remove and underleaf connect codex --remove, then delete ~/.underleaf (or run npm uninstall -g underleaf). Your documents are not touched." },
        ],
      },
      {
        heading: "Getting help in the terminal",
        content: [
          { type: "code", text: "underleaf guide\nunderleaf guide editing\nunderleaf --help\nunderleaf document write --help\nunderleaf render --help --json" },
          { type: "p", text: "underleaf guide prints this manual in the terminal, one topic at a time. --help on any command lists its options and examples; add --json for a machine-readable version." },
        ],
      },
      {
        heading: "Exit codes",
        content: [
          { type: "ul", items: [
            "0: success",
            "2: invalid input or a missing --target",
            "3: sign-in needed, or not allowed",
            "4: not found, conflict or stale revision (read again and retry)",
            "5: storage problem, or the outcome is unknown (check with underleaf operation receipt before retrying)",
            "6: quota exceeded or render failed",
            "7: timed out",
            "8: cancelled",
          ] },
        ],
      },
    ],
  },
  "cloud-and-sharing": {
    title: "Cloud, Sharing and History",
    sections: [
      {
        heading: "Your account",
        content: [
          { type: "p", text: "Sign in at underleaf.xyz with Google. Cloud documents are saved to Underleaf's servers and are available on any device you sign in on. Settings has your plan, usage, billing, privacy choices and the agents you have connected." },
        ],
      },
      {
        heading: "Share with teammates",
        content: [
          { type: "p", text: "Open a document and choose Share. Invite people by email and pick a role for each one. They see the document under Shared with you once they sign in with that Google address; until then the invite shows as pending." },
          { type: "ul", items: [
            "Owner: the person who created the document. Can edit, invite, change roles and remove people",
            "Can edit: can change the document and see who else has access",
            "Can view: can read the document and its PDF, but not change it",
          ] },
          { type: "p", text: "A document can be shared with up to 50 people, counting pending invites. Removing someone or lowering their role takes effect immediately, even in an editor they already have open." },
        ],
      },
      {
        heading: "Editing together",
        content: [
          { type: "p", text: "Everyone with a document open edits the same live copy. You see your teammates' cursors and selections with their names, and their changes as they type. Edits from a connected agent arrive the same way, so you can watch your agent work and keep typing." },
        ],
      },
      {
        heading: "Version history",
        content: [
          { type: "p", text: "Every save is a version, whether it came from you, a teammate or an agent. Open Version history from the command menu or the document's more options menu. Versions are listed newest first with who made them and a short summary; a person's saves within ten minutes are grouped into one entry. Pick a version to preview it, then restore it." },
          { type: "p", text: "Restoring replaces the document with that version as a new version of its own, so nothing is lost and a restore can itself be undone. Cmd+Z also undoes a restore you just made." },
          { type: "callout", variant: "tip", text: "Local files have version history too: the local editor shows the history kept beside the file, and the CLI has history list and history restore." },
        ],
      },
      {
        heading: "Inline AI",
        content: [
          { type: "p", text: "In cloud documents, select text or a block and use inline AI to rewrite, fix grammar, summarize, make it more formal, or draft a table, chart, equation or Mermaid diagram. Each suggestion is shown as a change you accept or reject. Inline AI is not available in the local editor; use your agent there instead." },
        ],
      },
      {
        heading: "Templates",
        content: [
          { type: "p", text: "Start a document from a template, or save your own page setup and content as one. Premium members can publish templates to the marketplace for others to use and upvote." },
        ],
      },
      {
        heading: "Moving documents between local and cloud",
        content: [
          { type: "p", text: "underleaf push copies a local file into a new cloud document, and underleaf pull copies a cloud document into a new local file. Images travel with the copy. The two copies are independent afterwards; editing one does not change the other." },
        ],
      },
      {
        heading: "Plans",
        content: [
          { type: "p", text: "Underleaf is free to use. Premium raises the inline AI limits and lets you publish templates to the marketplace. Current plans and limits are on the pricing page. The local CLI and editor are free, with no account and no export limits." },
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
          { type: "badges", items: ["Paragraph", "Heading", "Quote", "Lists", "Toggle", "Side by side", "Divider", "Page break"] },
        ],
      },
      {
        heading: "Academic writing",
        content: [
          { type: "p", text: "Display and inline equations, theorems, footnotes, a table of contents, cross-references to headings, figures, tables and equations, and citations backed by a BibTeX bibliography in IEEE or APA style. Headings can be numbered (1, 1.1, 1.1.1) or left plain from document settings." },
          { type: "badges", items: ["Equation", "Theorem", "Footnote", "Table of contents", "Cross-reference", "Citation", "Bibliography"] },
        ],
      },
      {
        heading: "Figures and data",
        content: [
          { type: "p", text: "Images, tables, code blocks with syntax highlighting, callouts, Mermaid diagrams, freehand and shape drawings, and charts. Charts come as bar, horizontal bar, stacked bar, stacked horizontal bar, line, area, scatter, pie and donut, and are edited as data rather than pictures." },
          { type: "badges", items: ["Image", "Table", "Code", "Callout", "Mermaid", "Drawing", "Chart"] },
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
            { key: "Cmd+P", desc: "Print or export as PDF" },
            { key: "Cmd+Shift+E", desc: "Export as PDF" },
            { key: "Cmd+=", desc: "Zoom in (Cmd+- zooms out, Cmd+0 fits the page to the window)" },
            { key: "Cmd+Alt+P", desc: "Show or hide the side panel" },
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
            { key: "Cmd+,", desc: "Subscript" },
            { key: "Cmd+.", desc: "Superscript" },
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
            "Use the outline sidebar to jump around a long document",
            "Save a named checkpoint before a big rewrite with underleaf history snapshot, or rely on version history to go back",
          ] },
        ],
      },
      {
        heading: "Fixing a render error",
        content: [
          { type: "p", text: "If the PDF does not render, the preview names the block that failed. Fix that block and the preview updates. From the terminal, underleaf check lists problems such as unknown citation keys, broken references and equations that cannot be typeset, without rendering. In cloud documents, inline AI can suggest a fix." },
        ],
      },
      {
        heading: "Imports",
        content: [
          { type: "p", text: "PDF, Word, Markdown and HTML files can be imported. Check tables, images and page breaks afterwards, because they are reconstructed from the source rather than copied." },
        ],
      },
      {
        heading: "The CLI says a command is not found",
        content: [
          { type: "p", text: "Open a new terminal so the PATH change from the installer applies, or run ~/.underleaf/bin/underleaf directly. If your agent does not see the Underleaf tools, run underleaf connect claude --check (or codex) and restart the agent." },
        ],
      },
      {
        heading: "macOS blocks the program",
        content: [
          { type: "p", text: "Install through the install script, npm or underleaf update. Copies installed that way run normally. A copy downloaded through a web browser is quarantined by macOS, so do not download the binary by hand." },
        ],
      },
      {
        heading: "Unsupported old files",
        content: [
          { type: "callout", variant: "warning", text: "Documents in the old block format from early versions of Underleaf are not converted and cannot be opened. Import a PDF, Word or Markdown copy instead." },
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
          { type: "p", text: "Documents are stored as structured JSON, not as markup. The editor is built on Plate. Every block renders to print HTML and CSS, math is typeset with KaTeX, and Chromium prints the pages. The editor preview, the CLI and the MCP server all print the same HTML, so they produce the same PDF." },
          { type: "badges", items: ["Plate", "HTML and CSS", "KaTeX", "MCP"] },
        ],
      },
      {
        heading: "Your data",
        content: [
          { type: "ul", items: [
            "Local files stay on your computer. The CLI and local editor send nothing about your documents anywhere. The CLI checks npm for a new version at most once a day, which you can turn off",
            "Cloud documents are stored by Underleaf so they can sync and be shared with the people you invite",
            "Inline AI sends the selected part of a document to an AI provider only when you use it",
            "Your agent runs under your own account with its own provider. What it reads is up to the scopes and folders you give it",
          ] },
          { type: "p", text: "The Privacy Policy has the full details, including analytics and how to opt out." },
        ],
      },
      {
        heading: "Help and feedback",
        content: [
          { type: "p", text: "Search these guides from the Help Center, or run underleaf guide in a terminal. To report a problem or ask a question, open an issue on the Underleaf GitHub repository." },
        ],
      },
    ],
  },
}
