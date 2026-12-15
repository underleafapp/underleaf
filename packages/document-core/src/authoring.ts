/**
 * How agents keep a document looking finished. Writes enforce the first rule
 * (hand styling is dropped and reported); the rest are `design-*` lint
 * warnings on the blocks a write touched, and `check` lists them all.
 */
export const DESIGN_RULES = Object.freeze([
  "Design: you choose structure, the theme chooses the look. Do not hand-style text or blocks: color, backgroundColor, fontFamily, fontSize, lineSpacing, style/className, chart dataset colors and Mermaid themes are dropped from agent writes (design-style-dropped). To change the look, set it with updatePublishing `style` (accent, fonts, heading, table and spacing settings) and `fontSize` / `lineSpacing`. Chart colors may use the tokens series-1 … series-6, accent and neutral.",
  "Design: spacing comes from the theme. Blank paragraphs and repeated page breaks or rules are collapsed to one; never use them as spacers.",
  "Design lint (warnings on the blocks you wrote): headings must not skip levels, be empty, run over 100 characters, carry hand-typed numbers when numbering is on, or stand with nothing under them; paragraphs over 1,500 characters, all caps or entirely bold; literal HTML or ::: markup in text (an error: it prints as-is); back-to-back callouts or callouts on over a quarter of blocks; charts over 6 series, pies over 7 slices, bar charts over 24 categories; tables over 8 columns; drawings over 4 colors. Fix them with the block's own edit, then move on.",
] as const)

/**
 * The curated block set agents should use for academic documents. Every
 * listed block has a fixed rendering and static checks, so an agent does
 * not need to inspect the PDF to trust it. Other node types still exist for
 * general editing; they are just not recommended for papers.
 */
export const ACADEMIC_AUTHORING_PROFILE = Object.freeze({
  profile: "academic" as const,
  blocks: [
    { type: "h1-h6", use: "Sections. Set publishing.headingNumbering (e.g. \"1.1\") for numbered sections; set it to false to turn numbering off. A heading with no higher heading before it starts at 1 (an h2 with no h1 is 1, not 0.1)." },
    { type: "p", use: "Body text, including inline_equation, footnote, ref and cite inline nodes." },
    { type: "li", use: "Bulleted or numbered lists (p with listStyleType)." },
    { type: "equation", use: "Display math as LaTeX in texExpression. Numbered (1), (2), … automatically; \\tag{} overrides one number." },
    { type: "img", use: "Figures. Give a caption; a referenced image is always a numbered figure." },
    { type: "table", use: "Tables. Captions render above the table, as journals expect." },
    { type: "barchart", use: "Data figures: bar, line, area, scatter, pie and more, written as a ```chart fence of JSON data (underleaf://guide/visuals). A numbered figure when captioned or referenced." },
    { type: "plot", use: "Graphs of functions of x (y = sin(x), x^2 - 3x), written as a ```plot fence of JSON (underleaf://guide/visuals). A numbered figure when captioned or referenced." },
    { type: "drawing", use: "Schematic figures from shapes (boxes, arrows, curves, labels) in a ```drawing fence. Prefer mermaid for flowcharts and sequence diagrams." },
    { type: "mermaid", use: "Diagrams with automatic layout (flowchart, sequence, state, ER, Gantt) in a ```mermaid fence." },
    { type: "terminal", use: "Program and command output as a terminal screenshot, in a ```terminal fence holding the raw text (ANSI colors kept). Use it for what a command printed; never a made-up image. Lines starting \"$ \" are commands. Attributes: title=\"…\" theme=\"dark|light\" chrome=\"mac|plain|none\" caption=\"…\". A numbered figure when captioned or referenced." },
    { type: "code_block", use: "Source listings." },
    { type: "ref", use: "Inline cross-reference: { type: \"ref\", target: \"<node id>\" } renders \"Figure 2\", \"Table 1\", \"Equation (3)\" or \"Section 2.1\"." },
    { type: "cite", use: "Inline citation: { type: \"cite\", keys: [\"smith2020\"], locator?: \"p. 4\", form?: \"prose\" }." },
    { type: "bibliography", use: "One per document, where the reference list should appear. Holds entries { key, type, title, authors, year, venue, … } and a style such as \"ieee\" or \"apa\"." },
    { type: "theorem", use: "Theorem-like container: { type: \"theorem\", kind: theorem|lemma|proposition|corollary|definition|remark|example|proof, title?, children: blocks }. Numbered amsthm-style: theorem, lemma, proposition and corollary share one counter; definition, remark and example count separately; proof is unnumbered and ends with a QED mark. Refs to one render \"Theorem 2\"." },
    { type: "entry", use: "```entry fence of JSON, \"kind\" first. Components: stats ({ figures: [{ value, label }] }), timeline ({ milestones: [{ date, event }] }), memo (to, from, cc?, date, subject), signature ({ signers: [{ name, role, image? }] }, image a PNG/JPEG/SVG data: URL), problem (question + solution, inline $math$). Whole pages: cover (title, subject?, author?, college?, registrationNumber?, date?, logo? as a data: URL; fills a page of its own wherever it is placed, normally first), resume and invoice (see guidance). Optional \"variant\": standard|boxed (problem, memo), plain|cards (stats), vertical|compact (timeline), side-by-side|stacked (signature), centered|minimal|academic (cover)." },
    { type: "footnoteDefinition", use: "Footnote text, referenced by footnote inline nodes." },
    { type: "callout", use: "A boxed note readers must not miss: ::: {.callout variant=\"tip\"} text ::: (variants info, warning, tip, note, success, error; optional icon=\"💡\" and title=\"…\"). One or two per document." },
    { type: "column_group", use: "Side-by-side columns: ::: {.columns} holding ::: {.column width=\"50%\"} … ::: divs (50/50, 66.67/33.33, or three of 33.33%). Use for before/after or comparison layouts, not for body text." },
    { type: "blockquote", use: "Quotations: > text." },
    { type: "hr", use: "A divider line: ---." },
    { type: "toc", use: "Table of contents built from the headings: a ```underleaf fence of {\"type\":\"toc\",\"children\":[{\"text\":\"\"}]}." },
    { type: "pagebreak", use: "Explicit page break: a ```underleaf fence of {\"type\":\"pagebreak\",\"children\":[{\"text\":\"\"}]}." },
  ],
  /** Blocks that print as a bare name (file attachments); everything else is fair game for reports and proposals. Video, audio, embeds and toggles are retired (node-examples.ts). */
  avoid: ["file"],
  guidance: [
    "Title, authors, abstract and keywords are not blocks: set `publishing.frontMatter` with setPublishing: `{ title, subtitle?, authors: [{ name, affiliations?: [0, 1], email?, orcid?, corresponding? }], affiliations: [\"…\"], abstract, keywords, date? }`. Author `affiliations` are ZERO-BASED indexes into `frontMatter.affiliations`; the PDF shows superscripts 1, 2, …. Do not also write the title as a heading.",
    "The look is document settings, not a style to apply: updatePublishing `style` with `accent` (#rrggbb), `bodyFont`, `headingFont`, `typeScale`, `headingWeight`, `headingColor` ink|accent, `headingStyle` plain|rule, `spacing`, `tableStyle` minimal|lined|striped|grid, `corners`, `surface` white|ivory|mist, plus top-level `fontSize`, `lineSpacing` and `justify`.",
    "Page layout sits beside the look, e.g. a compact paper `{ fontSize: 10, margin: \"compact\", justify: true, headingNumbering: \"1.1\" }`, thesis `{ fontSize: 12, margin: \"wide\", headingNumbering: \"1.1\", chapterBreaks: true }`.",
    "Running header and footer (updatePublishing): `header` true shows `headerText` (default \"{title}\"; `{section}` is the current h1), `headerSection` true adds the section name at the right, `footerText` (e.g. \"Confidential\") sits left of the page number.",
    "Other print touches: `watermark` (up to 24 characters, e.g. \"DRAFT\") is a faint diagonal word on every page; `coverFullBleed` true with `coverBackground` (#rrggbb) runs the cover to the paper edge. Links (http, https, mailto) are clickable in the PDF and headings become bookmarks.",
    "Whole-page entry kinds (put a pagebreak before one unless it is the first block): resume ({ name, links: [{ label, url? }], sections: [{ title, entries?: [{ title, tags?, titleRight, subtitle, subtitleRight, bullets: [] }], lines?: [{ label, value }] }] }), the classic one-column LaTeX resume: entries are a bold title with a right-aligned date or place over an italic subtitle row; a section titled Projects uses tags (one line of text, such as Rust, TypeScript; a list is joined) instead of a subtitle; skills go in lines. Every field is text.",
    "Invoice entry ({ title, number, issued, due, from, billTo, items: [{ description, quantity, price }], currency, taxRate, notes }): a whole page; amounts and totals are computed. Fields are text, and numbers are read as their digits: quantity 2, price 120.00, taxRate 19 (a percent, with or without %).",
    "Front matter prints at the start of the body. A cover page is a separate first page: updatePublishing `{ coverPage: { title?, author?, subject?, date?, college?, registrationNumber?, lines?: [{ label, value }], variant?: centered|minimal|academic, logo? } }` adds it; fields merge, `enabled: false` hides it, null removes it. Empty fields fall back to the front matter.",
    "The cover `logo` is a PNG, JPEG, WebP, GIF or SVG base64 data URL, drawn above the title. Checks report an affiliation index out of range (error) and keywords without an abstract (info).",
    "Write sections as Underleaf Markdown with insertMarkdown / replaceWithMarkdown (read them back with document_read format compact); the grammar is in underleaf://guide/academic.",
    "Never write numbers for figures, tables, equations, sections or citations by hand; use ref and cite so numbering stays correct.",
    "Ref targets are node IDs. Only headings, equations, figures (img, mermaid, drawing, barchart, plot, terminal), tables and numbered theorem-like blocks (not proofs) can be referenced.",
    "Every operation result lists broken refs, unknown citation keys, equations that will not convert and avoided blocks in diagnostics; `document_check` (MCP) / `underleaf check` (CLI) returns the same list without writing. Fix those before rendering.",
    "After rendering, diagnostics with a layout-overflow-* code or severity error identify the block to fix; info diagnostics (such as block-avoid) are guidance, and a list with no errors or warnings means the layout is sound.",
    "Design: you write structure, the theme sets the look. Hand styling (colors, fonts, sizes, line spacing, chart hex colors, Mermaid themes) and blank-paragraph spacers are dropped from agent writes; change the look with updatePublishing `style`. Fix design-* warnings on blocks you wrote. Full rules: underleaf://guide/academic, Design.",
  ],
})

/**
 * The Underleaf Markdown dialect in one place, rendered into the MCP guides
 * and the docs. Agents read it with `document_read` `format: "compact"` and
 * write it with `insertMarkdown` / `replaceWithMarkdown`; the web editor
 * accepts the same grammar on paste.
 */
export const UNDERLEAF_MARKDOWN_GRAMMAR = Object.freeze([
  "GFM: headings, emphasis, links, bulleted/numbered/task lists, tables, quotes, `---`, code fences, footnotes `[^n]`.",
  "Math: inline `$x^2$` (prices like `$5 and $10` stay text); display `$$` … `$$ {#eq-id}` (LaTeX, `\\tag{}` allowed).",
  "Figure: `![caption](url) {#fig-id}`. Table: a `Table: caption {#tab-id}` line, then the GFM table (a caption line right after the table works too).",
  "Block IDs: a trailing `{#id}` names a heading, paragraph, list item, image, equation, table or code block (on the `$$` closing line, or alone on the line after an image). `document_read` compact output carries one on every block. IDs are at most 256 characters. Reusing a replaced block's `{#id}` keeps references to it valid; an ID already used elsewhere in the document is rejected. Nested blocks (table cells, quote paragraphs) get fresh IDs; only an `underleaf` fence keeps the IDs it carries.",
  "Citations: `[@key]`, `[@key, p. 4]`, `[@a; @b]`, `@{odd;key}` for keys that are not plain `[A-Za-z0-9_:.-]` tokens; `[@a]{.prose}` for prose form. A bare `@id` is a cross-reference when `id` is a node ID (including one defined in the same Markdown), otherwise a prose citation. It prints its kind (\"Figure 2\", \"Theorem 1\"), so a word like \"Figure\" typed before it is dropped. `-@id` renders the number only; `@id{.page}` renders the page the target starts on (\"see page @fig-loss{.page}\").",
  "Theorem-like blocks are pandoc fenced divs: `::: {.theorem #thm-main title=\"Main result\"}` … `:::` (classes .theorem .lemma .proposition .corollary .definition .remark .example .proof; `title` is a JSON string; for .proof it replaces the word \"Proof\"). The body is Markdown (paragraphs, lists, `$$` equations, each with its own `{#id}`); refer to one with `@thm-main`. Do not nest a theorem in a theorem.",
  "Callouts and columns use the same divs: `::: {.callout #tip-1 variant=\"warning\" icon=\"⚠️\" title=\"Before you start\"}` … `:::` (body is text or blocks); `::: {.columns}` holding one `::: {.column width=\"50%\"}` … `:::` per column, each column any blocks (a callout, a list, an image) but not more columns.",
  "Front matter: pandoc-style YAML between `---` lines at the very top sets the title block (`title`, `subtitle`, `author` as names or `{name, affiliation, email, orcid, corresponding}`, `abstract: |`, `keywords`, `date`), merged into publishing.frontMatter. `cover: true` adds a cover page from those fields; `cover:` with a map sets its own (`organization`, `subject`, `variant: centered|minimal|academic`, `lines` of `\"Label: value\"`).",
  "Bibliography: a ```bibtex fence creates or merges into the single bibliography (existing keys win); problems come back as diagnostics.",
  "Charts: a ```chart {#id} fence holding the chart's fields as JSON (`chartType`, `labels`, `datasets`, `title`, axis labels, `caption`, `width`). Drawings: a ```drawing {#id} fence holding `{ \"shapes\": [...], \"caption\"?, \"width\"? }`. Graphs: a ```plot {#id} fence holding `{ \"functions\": [\"sin(x)\", \"x^2/4\"], \"xMin\"?, \"xMax\"?, ... }`. Mermaid: a ```mermaid {#id} fence holding the diagram source. Terminal output: a ```terminal {#id} fence holding the raw text of what a command printed (ANSI colors kept; lines starting `$ ` are commands), with `title=\"…\"`, `theme=\"dark|light\"`, `chrome=\"mac|plain|none\"`; never fake a screenshot with an image. Any of the four also takes `caption=\"…\"` and `width=\"60%\"` after the ID. All four are figures: refer to them with `@id`. Full reference in underleaf://guide/visuals.",
  "Everything else (toc, pagebreak, an inline date, styled text, drawings with hand-drawn ink): a ```underleaf fence holding one JSON node, exactly as `document_read` prints it; `underleaf_read` action `node_schema` gives a complete example of any block.",
  "Missing IDs are generated from the operationId, so retries are idempotent. Unknown citation keys, refs to missing IDs, malformed fences and BibTeX problems return as diagnostics on the new blocks.",
] as const)

/**
 * Charts, drawings and diagrams, written for agents. Rendered into the MCP
 * guide resource and the docs, so the reference never drifts from the code.
 */
export const VISUAL_BLOCKS_GUIDE = Object.freeze({
  charts: [
    "Write ```chart {#fig-id} with a JSON object of chart fields. One renderer draws the editor preview and the PDF, so what you write is what everyone sees.",
    "`chartType`: bar (default), horizontalBar, stackedBar, stackedHorizontalBar, line, area, scatter, pie, donut.",
    "`labels` are the categories; each `datasets` entry is `{ label, data: [one number per label], color? }`. Pie and donut use the first dataset, one slice per label (`colors: [...]` per slice). Colors come from the theme; leave them out, or use a palette token (series-1 … series-6, accent, neutral). Hex and CSS colors are dropped.",
    "Scatter: give each dataset `points: [[x, y], ...]` (labels can be empty).",
    "Optional: `title`, `xAxisLabel`, `yAxisLabel`, `showValues`, `showLegend` (default on for 2+ series), `showGrid` (default on), `beginAtZero` (line/scatter), `barRadius` 0-20, `caption`, `width` (\"60%\" or pixels), `align` left|center|right.",
    "Change one field later with setElementProperties, e.g. `{ nodeId, properties: { chartType: \"line\" } }`.",
  ],
  plots: [
    "Write ```plot {#fig-id} with a JSON object: `functions` (up to 8; each a string like \"x^2 - 3x + 2\" or `{ expression, label? }`), `xMin`/`xMax` (default -10 to 10), and optional `yMin`/`yMax` (left out, the view fits the curves), `title`, `xAxisLabel`, `yAxisLabel`, `showGrid`, `showLegend` (default on for 2+ functions), `caption`, `width`, `align`.",
    "Expressions are in x: + - * / ^ (or **), implied multiplication (2x, 3sin(x), (x+1)(x-1)), |x|, constants pi and e, and sin cos tan sec csc cot asin acos atan sinh cosh tanh exp ln log (base 10) log2 sqrt cbrt abs floor ceil round sign min max pow mod. A leading `y =` or `f(x) =` is ignored. Asymptotes and undefined points are left as gaps.",
  ],
  drawings: [
    "Write ```drawing {#fig-id} with `{ \"shapes\": [...], \"caption\"?, \"width\"? }` (a bare array of shapes also works). Shapes are compiled into pen strokes, so the person can keep drawing on top by hand.",
    "The canvas is 100 wide and 75 tall; [0, 0] is the top-left corner and y grows downward. Keep shapes inside it.",
    "Shapes: `{kind:\"line\", from, to}`, `{kind:\"arrow\", from, to, head?: end|start|both}`, `{kind:\"rect\", at:[x,y], size:[w,h], radius?}`, `{kind:\"ellipse\", center, radius: r or [rx, ry]}`, `{kind:\"polygon\", points}`, `{kind:\"polyline\", points}`, `{kind:\"curve\", points, closed?}` (smooth through the points), `{kind:\"text\", at, text, size?: 3, align?: left|center|right}`.",
    "Every shape takes `id?`, `color?` (CSS color), `weight?` (line weight, default 3), `dashed?`, `fill?` (closed shapes; pick a light color), `label?` (text centered in the shape, or above a line or arrow) and `labelSize?` (default 2.6).",
    "Text is drawn as single-stroke lettering about 0.7 × size wide per character; lowercase prints as small capitals. Size boxes to fit their labels.",
    "Edit a drawing by replacing its shapes: setElementProperties `{ nodeId, properties: { shapes: [...] } }`, or replaceWithMarkdown with a new ```drawing fence. Hand-drawn strokes are kept; only shape strokes are rebuilt.",
  ],
  sizing: [
    "Resize charts, drawings, Mermaid diagrams and images with setElementProperties `{ nodeId, properties: { width: \"60%\", align: \"center\" } }`. Percentages are of the text column; a number is pixels.",
  ],
  mermaid: [
    "For flowcharts, sequence diagrams, state machines, Gantt charts and ER diagrams, prefer ```mermaid {#fig-id} caption=\"…\": layout is automatic. Use a drawing only when you need free placement. When asked to make a document visual, choose the block that fits the content: a chart for numbers, a plot for a function, mermaid for a process, hierarchy, tree or graph, an entry block for key figures or milestones, a table for structured facts. Drawing is the last resort. Keep node labels short (a few words, no arrows, comparisons or code like lo=0 inside a label) and put detail in the caption or the text; a diagram should stay well under a page tall.",
  ],
})
