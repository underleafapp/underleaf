# Underleaf
**Where a document becomes submission-ready.**

Underleaf is a document editor for work that goes to a journal, a thesis office, a grant portal or a printer. In those places the format is a rule. Underleaf gives you real pages (size, margins, columns, fonts), numbered equations, theorems and cross-references, citations with bibliography styles, and a PDF you can check before you send it.

It is not a general-purpose collaborative doc editor. Tools like Claude Docs are good for documents people read on a screen. Underleaf is for the document that has to meet a spec.

This is the list of what Underleaf does today.

## How the PDF is made
- **One print renderer.** A document becomes print HTML with KaTeX math and Paged.js pagination. Chromium prints it. The editor uses the browser's print dialog to save the PDF. The CLI and MCP print the same HTML in headless Chromium.
- **Live preview.** The PDF pane shows the paginated pages beside the editor as you write.
- **Layout checks.** When the CLI or MCP renders, Chromium measures the pages and reports layout overflow as diagnostics an agent can fix.
- **Real page settings.** Page sizes A4, Letter, Legal, A3, A5 and B5. Compact, normal or wide margins. One or two columns. Font family and size, line spacing, justified text, page numbers, headers and footers.
- **Bundled fonts.** A font catalog ships with the product and loads into the print view. Set a font for the whole document or for a single block.
- **Page templates.** *Article*, two-column *Conference paper* (front matter spans both columns) and *Thesis* (wide margins, numbered headings, chapters on new pages). Switch from the document settings menu.
- **Where your document stays.** Local files render on your machine. Cloud documents are stored in your account.

## Submission-ready writing tools
- **Front matter.** Title, subtitle, authors with affiliation marks, e-mails and ORCID iDs, abstract and keywords from one dialog. Agents set the same fields with `publishing.frontMatter`. It prints at the start of the body.
- **Cover page.** Title, authors, dates and custom lines, in *centered*, *minimal* or *academic* layout.
- **Numbering.** Automatic equation numbers, heading numbering (for example 1, 1.1, I, a), figure and table numbers, and live labels in the text ("Figure 2", "Equation (3)").
- **Cross-references.** Reference figures, tables, equations, theorems and sections. Type `/` and choose *Reference*, or use a bare `@id` in Markdown.
- **Citations and bibliography.** Cite with `[@key]` or the `/` menu. The bibliography block is an entry-by-entry editor with BibTeX import and ten citation styles: IEEE, APA, Chicago author-date, MLA, Nature, Vancouver, Harvard, ACM, American Physics Society and Springer Basic. It hints at entries you never cited.
- **Theorems and proofs.** Theorem, Lemma, Proposition, Corollary, Definition, Remark, Example and Proof blocks with amsthm-style numbering and a closing mark on proofs.
- **Footnotes, table of contents and page breaks.** Numbered footnotes, an automatic table of contents and hard page breaks.
- **Authoring diagnostics.** Unresolved references and citations are reported so they can be fixed before export.

## Blocks
Everything in a document is a native block.
- **Text.** Headings H1 to H6, paragraphs, block quotes, bold, italic, underline, strikethrough, highlight, sub- and superscript, links, and Markdown shortcuts.
- **Lists.** Bullet, numbered, task and nested lists, with custom start numbers.
- **Code.** Code blocks with syntax highlighting.
- **Math.** Inline and display equations (KaTeX), with captions.
- **Images.** Upload, set width and alignment, and add captions.
- **Tables.** Visual tables with header rows and captions.
- **Charts.** Bar, horizontal bar, stacked bar, line, area, scatter, pie and donut charts from a data table.
- **Mermaid diagrams.** Paste Mermaid, get a live preview, and print it as vector text. Diagram types that need HTML labels are rasterized so they print intact.
- **Drawings.** Freehand drawings that print as figures.
- **Callouts.** Info, warning, tip, note, success and error styles.
- **Dividers.** Horizontal rules and page breaks.

## Documents and history
- **Autosave.** Cloud documents save about 1.5 seconds after a change. Saves use version checks, and a conflict dialog helps when two writers collide.
- **Version history.** Every committed save is a version, with who made it and a short summary. Saves by one person within 10 minutes fold into one entry. Restoring a version is itself saved as a new version. Named checkpoints are listed with them.
- **Local history.** Local files keep their history in a hidden `.<name>.history/` folder beside the file.
- **Offline notice.** A banner tells you when you are offline.
- **Dark mode.** Light, dark or system theme.
- **Keyboard shortcuts.** Formatting, block, move and workspace shortcuts, including save, command menu, PDF preview toggle and undo/redo. See Help, Keyboard Shortcuts.
- **Phone-friendly PDF viewer.** The PDF viewer supports touch and pinch-to-zoom.

## Local files, no account
- **Free and offline.** The CLI and MCP create, edit, check, render and export local `.underleaf` files. No account is needed and nothing leaves the machine.
- **Local editor.** `underleaf open` serves the same visual editor from your machine at a 127.0.0.1 address, with a live preview. Every change is written to the file.
- **Local history and templates.** Version history, checkpoints and templates work without an account.
- **Render formats.** PDF, PNG, HTML, Markdown and DOCX. Local DOCX is not metered.
- **Reviewed imports.** Imported files are reviewed before they are committed.
- **Clearly separate from the cloud.** `push` and `pull` copy a document between a local file and a cloud document. Each copy is one-way and nothing stays linked.

## Cloud account
- **Synced documents.** Documents live in your account and sync across devices.
- **Sharing and live editing.** Share a document by email as an editor or a viewer. People edit together in a live room, with shared cursors and selections.
- **Template marketplace.** Browse, use and upvote templates. Publishing a template needs Premium.
- **Inline AI.** Select a block to rewrite, summarize, fix grammar or make it formal. Math, tables, charts and Mermaid diagrams can be drafted too. Every suggestion appears as a diff you accept or reject. Mermaid output is rendered and checked before you see it.
- **Imports.** Import a DOCX file or a PDF. Text PDFs are read in the browser. Scanned pages use OCR.
- **DOCX export.** Weekly quota by plan. See the pricing page.
- **Accounts.** Sign in with Google. Paid plans are billed through Dodo.

## Bring your own agent
Underleaf has no built-in chat. Agents such as Claude Code and Codex use the same blocks you write with, through the CLI and the MCP server.
- **Underleaf Markdown.** Agents read and write a compact Markdown dialect (GitHub-flavored Markdown, `$...$` math, `{#id}` block IDs, `[@key]` citations, a BibTeX fence). Anything it cannot express round-trips as a JSON fence, so nothing is lost.
- **Operations.** Insert or replace Markdown, find and replace text, update publishing settings and variables, manage assets, templates and history.
- **Check and render.** `underleaf check` reports diagnostics. Render jobs produce PDF, PNG, HTML, Markdown or DOCX.
- **Device sign-in.** Connect with a named, scoped token you can revoke in Settings.
- **Open editors follow.** When an agent changes a document, open editors pick the change up.
- **Guides.** `underleaf guide` and the `underleaf://guide/*` MCP resources hold the manual.
