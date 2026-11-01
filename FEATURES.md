# Introducing Underleaf ✨
**Turn messy notes and rough ideas into beautifully typeset academic PDFs—instantly, right in your browser.**

Underleaf is a next-generation document editor that combines an intuitive visual canvas, smart building blocks, and inline AI to make writing assignments, reports, and papers completely effortless.

Here is an exhaustive list of everything you can do with Underleaf:

## 🚀 The Core Editor Experience
- **Instant Cloud Storage:** Everything auto-saves to the cloud as you type (auto-saving 1.5 seconds after any change). Sign in to sync your documents across sessions.
- **Offline Awareness:** Lose your internet? A connectivity banner lets you know you're offline. Editing remains available, but changes won't sync until you reconnect.
- **Time-Travel History & Undo:** Underleaf automatically takes background snapshots of your work (every 30 seconds and after every compile, up to 100 per draft). Enjoy unlimited-feeling Undo/Redo (up to 50 steps) across your entire document.
- **Power-User Keyboard Shortcuts:** Keep your hands on the keyboard with native shortcuts for Save (`Ctrl+S`), Undo (`Ctrl+Z`), Redo (`Ctrl+Shift+Z` or `Ctrl+Y`), New Draft (`Ctrl+Alt+N`), Compile PDF (`Ctrl+Enter`), and Download PDF (`Ctrl+Shift+Enter`).
- **Smart Draft Management:** Your documents are listed on the dashboard, with the 10 most recent in the menubar's quick-switcher.
- **Markdown-Flavored Rich Text:** Type naturally. The editor supports familiar markdown shortcuts for bolding, italics, and formatting on the fly.
- **Seamless Drag-and-Drop:** Compose your document like Lego bricks. Drag, drop, and rearrange sections effortlessly. A gorgeous drag overlay shows you exactly what you're moving.
- **Rich Sidebar Navigation:** Never lose track of your work in long documents. The sidebar features categorized sections and mini-previews (like tiny images, code snippets, or colored dots for alerts).
- **Real-Time Status Indicators:** Visual dots in your sidebar let you know exactly what's going on—red dots alert you to missing fields or errors, and amber dots show which blocks have changed since your last PDF compile.
- **Premium Aesthetics:** Work comfortably late into the night with a beautifully crafted Dark Mode (or sync with your system), fluid micro-animations, and stunning Geist variable typography.
- **Mobile-Ready Viewing:** Need to review on the go? Underleaf's PDF viewer supports touch, pinch-to-zoom, and slide-in panels optimized for phone screens.

## 🧱 Active Smart Building Blocks & Customizations
Every element in Underleaf is a specialized block with unique abilities and visual variants. The list below reflects the active Plate editor and export implementation:
1. **Professional Cover Pages:** Add titles, authors, dates, university details, registration numbers, and custom lines. Instantly switch between *Centered*, *Minimal*, or *Academic* layouts.
2. **Rich Sections:** Standard text blocks with H1-H6 heading controls, left/center/right alignment, and *Plain* or *Decorative* styling.
3. **Beautiful Code Snippets:** Paste your code and get instant syntax highlighting and optional line numbers.
4. **Media & Images:** Effortlessly upload images from your device. Adjust widths, align them, crop with aspect-ratio presets, and add captions.
5. **Flexible Tables:** Build data grids visually. Toggle headers on or off, add captions, and choose between *Default* or *Minimal* grid styling.
6. **Table of Contents:** Auto-generate a perfect ToC based on your document structure, complete with a customizable title.
7. **Structural Dividers:** Break up your page visually with Horizontal Rules in 5 styles (*Line*, *Dashed*, *Dotted*, *Thick*, or invisible *Spacer*). Plus, insert strict Page Breaks.
8. **Advanced Math:** Type complex formulas effortlessly. Toggle between inline math or standout block equations, and add descriptive captions.
9. **Interactive Bar Charts:** Build clean bar charts on the fly with a visual data table. Customize your colors, adjust the bar roundness, and toggle value labels—no external tools needed.
10. **Callouts & Alerts:** Draw attention to important notes with six semantic styles: *Info*, *Warning*, *Tip*, *Note*, *Success*, and *Error*. *Danger* remains a compatibility alias for *Error*.
11. **Block Quotes:** Perfect for referencing literature. Include the quote and author citation.
12. **Lists:** Full bullet, numbered, task, nested, and restarted lists with custom start numbers.
13. **Footnotes:** Add numbered footnotes with rich definitions; unresolved or editor-only footnote nodes remain visible and produce export diagnostics.
14. **Drawings:** Add persisted freehand drawings that render as figures when their SVG/PNG export is available, with a visible fallback while unavailable.
15. **Mermaid Diagrams:** Paste Mermaid DSL and get an instant live preview. Pick a theme, caption the diagram, and it renders crisply in the PDF — labels become native SVG text, and diagram types that rely on HTML labels (e.g. venn) are automatically rasterized to keep them intact in the PDF.
16. **References and Citations:** Cross-reference figures, tables, equations, and sections, and cite sources from a bibliography, without writing any JSON. Type `/` and choose *Reference* or *Cite*, or type `[@`, and pick from a searchable list that shows the numbers the PDF will use. Chips in the text show those numbers live ("Figure 2", "Equation (3)", "[3]", "[2, p. 4]"). The bibliography block is an entry-by-entry editor with BibTeX import, ten citation styles, and a hint for entries you never cited.
17. **Front Matter:** Title, subtitle, authors with affiliation marks, e-mails and ORCID iDs, abstract and keywords from one "Front matter" dialog (or `publishing.frontMatter` for agents); prints at the start of the body, and fills an empty cover page with the same values.
18. **Theorems and Proofs:** `/Theorem`, `/Lemma`, `/Proposition`, `/Corollary`, `/Definition`, `/Remark`, `/Example` and `/Proof` blocks with amsthm numbering (one shared counter for theorem-like statements, separate ones for definitions, remarks and examples), italic statements, a closing ∎ on proofs, and live labels you can cross-reference.
19. **Page Templates:** Switch between *Article*, two-column *Conference paper* (front matter spans both columns) and *Thesis* (wide margins, numbered headings, chapters on new pages) from the document settings menu.

Resume blocks and standalone shape primitives are not active Plate block types and are intentionally not advertised as supported editor features.

## 🤖 AI and Your Own Agents
Bring the assistant you already use. Underleaf has no built-in chat; it gives external agents the same blocks you write with.
- **Inline AI:** Select text and rewrite, summarize, fix grammar, or make it more formal. Every suggestion appears as a diff you accept or reject.
- **Live Browser Tools:** Compatible browsers automatically let external assistants read and edit the open document through WebMCP, with no floating setup panel. Revision checks, save verification, change review, guarded undo, and a Stop command protect ongoing work.
- **External Agent Workflows:** Codex and other MCP assistants can connect to an open Underleaf page in Helium through a local companion. Agents can find, create, open, duplicate, edit, save, import PDF/Word, upload images, and export documents through the app's normal workflows. Multiple connected pages require a chosen target; exports return usable files to the assistant.
- **CLI and MCP Internal Release:** Agents can also work with native local files or saved cloud documents while the website is closed. The same document engine supports editing, publishing, assets, templates, history, reviewed imports and durable exports. Local PDF/PNG/Typst/HTML/Markdown rendering includes its own compiler, fonts and diagram renderer; DOCX retains the website's online quota policy. Clean website documents refresh after external saves, and unsaved edits use conflict recovery. One sign-in is shared by CLI and MCP, with revocable connections in Settings. Platform releases require installed-artifact verification before public distribution. See `docs/underleaf-cli.md`.
- **Inline AI on Diagrams:** Inside any Mermaid block, one-click *Simplify*, *Expand*, or *Fix Syntax* presets plus a custom prompt box. Generated diagrams are rendered and validated before you see them — the diff review shows a live preview of the diagram, so you approve an actual picture, not raw source.

## 📄 Instant, Zero-Server PDF Generation
- **Local Millisecond Rendering:** Your PDFs are generated entirely on your own device in the blink of an eye. No loading bars, no waiting in queues.
- **Total Privacy:** Because PDF compilation happens in your browser, your sensitive assignments are never uploaded to a cloud rendering server.
- **Live Split-View:** See your beautiful, print-ready document take shape side-by-side as you edit your blocks.
- **Professional Typesetting:** Underleaf uses a state-of-the-art typesetting engine under the hood. Your final PDF will look like it was meticulously designed in LaTeX, but with zero coding required.
- **Developer Source Viewer:** Inspect the generated Typst source from PDF preview. For safe manual editing, open Markdown source for the active block so sibling content and the block's stable identity are preserved.
- **Flexible Export:** Download as DOCX (with a weekly quota), compress embedded images to shrink file size, and choose from A4, US Letter, Legal, A3, A5, or B5 with compact, normal, wide, or custom margins.
