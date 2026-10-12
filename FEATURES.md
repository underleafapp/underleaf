# Introducing Underleaf ✨
**Turn messy notes and rough ideas into beautifully typeset academic PDFs—instantly, right in your browser.**

Underleaf is a next-generation document editor that combines an intuitive visual canvas, smart building blocks, and an autonomous AI co-pilot to make writing assignments, reports, and papers completely effortless.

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

Resume blocks, bibliography entries, cross-reference fields, and standalone shape primitives are not active Plate block types and are intentionally not advertised as supported editor features.

## 🤖 Meet Your AI Co-Pilot
Why write alone when you have an expert assistant built right into your workspace?
- **Conversational Interface:** Chat with the AI side-by-side with your document. Your conversations are saved automatically across sessions.
- **Total Context Awareness:** The AI reads and understands your entire document structure, allowing it to provide hyper-specific suggestions and edits.
- **Autonomous Canvas Control:** The AI doesn't just give you text to copy-paste. It can autonomously add new blocks, update existing ones, delete sections, or completely reorder your document for better flow.
- **Mass-Editing Power:** Ask the AI to rewrite your entire assignment or change the formatting of multiple blocks simultaneously.
- **Intelligent Prompting:** If the AI is unsure about a design decision or requirement, it will actively ask *you* clarifying questions before proceeding.
- **Smart Templating:** The AI can analyze your content and automatically apply the best overarching visual template and PDF settings for your specific assignment type.
- **Document Settings Management:** Let the AI come up with a catchy title or adjust the metadata for you.
- **Transparent Action Markers:** Never guess what the AI changed. Every action it takes on your canvas is logged in the chat as a clear, visual marker.
- **Live Browser Tools:** Compatible browsers automatically let external assistants read and edit the open document through WebMCP, with no floating setup panel. Revision checks, save verification, change review, guarded undo, and a Stop command protect ongoing work.
- **External Agent Workflows:** Codex and other MCP assistants can connect to an open Underleaf page in Helium through a local companion. Agents can find, create, open, duplicate, edit, save, import PDF/Word, upload images, and export documents through the app's normal workflows. Multiple connected pages require a chosen target; exports return usable files to the assistant.
- **CLI and MCP Internal Release:** Agents can also work with native local files or saved cloud documents while the website is closed. The same document engine supports editing, publishing, assets, templates, history, reviewed imports, AI turns and durable exports. Local PDF/PNG/Typst/HTML/Markdown rendering includes its own compiler, fonts and diagram renderer; DOCX retains the website's online quota policy. Clean website documents refresh after external saves, and unsaved edits use conflict recovery. One sign-in is shared by CLI and MCP, with revocable connections in Settings. Platform releases require installed-artifact verification before public distribution. See `docs/underleaf-cli.md`.
- **Inline AI on Diagrams:** Inside any Mermaid block, one-click *Simplify*, *Expand*, or *Fix Syntax* presets plus a custom prompt box. Generated diagrams are rendered and validated before you see them — the diff review shows a live preview of the diagram, so you approve an actual picture, not raw source.

## 📄 Instant, Zero-Server PDF Generation
- **Local Millisecond Rendering:** Your PDFs are generated entirely on your own device in the blink of an eye. No loading bars, no waiting in queues.
- **Total Privacy:** Because PDF compilation happens in your browser, your sensitive assignments are never uploaded to a cloud rendering server.
- **Live Split-View:** See your beautiful, print-ready document take shape side-by-side as you edit your blocks.
- **Professional Typesetting:** Underleaf uses a state-of-the-art typesetting engine under the hood. Your final PDF will look like it was meticulously designed in LaTeX, but with zero coding required.
- **Developer Source Viewer:** Inspect the generated Typst source from PDF preview. For safe manual editing, open Markdown source for the active block so sibling content and the block's stable identity are preserved.
- **Flexible Export:** Download as DOCX (with a weekly quota), compress embedded images to shrink file size, and choose from A4, US Letter, Legal, A3, A5, or B5 with compact, normal, wide, or custom margins.
