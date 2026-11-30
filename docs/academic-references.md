# Academic documents: references, citations and block contracts

Underleaf aims to be what agents write academic documents in instead of
LaTeX. The advantage comes from making each LaTeX failure mode either
impossible to write or a structured diagnostic tied to a block:

| LaTeX failure | Underleaf |
|---|---|
| `\ref` to a missing label shows `??` after several compiles | `ref` targets a node ID; a missing or unreferenceable target is reported on every edit |
| `\cite` with an unknown key | `cite` keys are checked against the bibliography on every edit |
| Overfull hbox from wide display math | `typst-layout` warning on the equation's block |
| One bad macro aborts the build | Unconvertible LaTeX falls back to visible source with an error on that block; the rest compiles |
| Hand-numbered figures drift | Numbers come from Typst; agents never write them |

## Nodes

- `ref` (inline, void): `{ type: "ref", target: "<node id>", form?: "number" }`.
  Targets can be headings, equations, figures (`img`, `mermaid`, `drawing`),
  tables and numbered theorem-like blocks. A reference renders as "Figure 2",
  "Table 1", "Equation (3)", "Theorem 2", "Definition 1" or "Section 2.1". `form: "number"` renders just the number. A reference to an
  unnumbered heading renders as `Section “Methods”`.
- `cite` (inline, void): `{ type: "cite", keys: [...], locator?: "p. 4",
  form?: "prose" }`.
- `bibliography` (block, void, one per document): `{ entries, style?,
  title? }`. Entries use a small BibTeX-like vocabulary: `key`, `type`,
  `title`, `authors` ("Family, Given"), `year`, `venue`, `volume`, `issue`,
  `pages`, `publisher`, `institution`, `doi`, `url`, and similar fields.
  Typst renders it natively. Entries are converted to Hayagriva and passed
  inline, and Typst's CSL engine formats them in the requested style (ieee,
  apa, chicago-author-date, mla, nature, vancouver, …). Only cited entries are
  listed.

- `theorem` (block container): `{ type: "theorem", kind, title?, children }`
  with `kind` one of `theorem`, `lemma`, `proposition`, `corollary`,
  `definition`, `remark`, `example`, `proof`. Children are ordinary blocks
  (paragraphs, lists, equations, …). See "Theorem-like blocks" below.

Schemas and static checks live in `packages/document-core/src/references.ts`.
Shape errors (an empty key list, duplicate keys, a malformed DOI, an unknown
style) fail V2 validation. Integrity problems never block saving, because
deleting a figure must not make a document unsavable. These are reported
instead:
- an unresolved ref
- an unsupported ref target
- an unknown citation key
- a citation with no bibliography
- a second bibliography
- uncited entries (info)

## Importing BibTeX

Researchers and agents already have `.bib` files, so the bibliography can be
filled from BibTeX directly instead of from hand-written JSON.

`parseBibtex(source)` (`@underleaf/document-core/bibtex`) is a deterministic,
dependency-free parser that returns `{ entries, diagnostics }` and never
throws. The `importBibtex { bibtex, bibliographyId?, onConflict? }` operation,
`underleaf bibliography import --bibtex refs.bib`, and the bibliography
block's "Import BibTeX" panel in the editor all use it.

Supported:
- Types: `@article`, `@inproceedings`/`@conference`, `@book`,
  `@incollection`/`@inbook` (chapter), `@phdthesis`/`@mastersthesis`
  (thesis), `@techreport` (report), `@misc`, `@unpublished` (misc), and
  `@online`/`@electronic`/`@www` (web). Other types import as `misc` with a
  warning.
- `@string` macros, `#` concatenation, `@comment` and `@preamble` (ignored),
  brace and quote delimiters (nested braces), `{}` or `()` entries, bare
  numbers, and the `jan`…`dec` month macros.
- Names split on `and` into "Family, Given": "Given Family", "Family, Given",
  "von Family, Given", suffixes, and `{Corporate Name}` kept whole. `others` is
  skipped with a warning.
- LaTeX accents (`\"o`, `\'e`, `\c{c}`, `\v{s}`, `\'\i`, …), `\ss`, `\o`,
  `\aa`, `\l`, `\&`, `\%`, `\$`, `\_`, `--`, `---`, `\TeX`, `\emph{}`/`\url{}`
  wrappers, and outer protective braces. Inline `$math$` passes through.
- Field mapping: `journal`/`booktitle` → `venue`; `school`/`institution`/
  `organization` → `institution`; `number` → `issue`; `pages` `12--19` →
  `12-19`; DOIs lose `https://doi.org/` and `doi:`; `url` must be http(s);
  `urldate` → `accessed`; arXiv `eprint` → `url` when none is given.

Never silent: fields with no mapping come back as one
`bibtex-unmapped-field` warning per entry, LaTeX the importer cannot convert
as `bibtex-latex-command`, and values that fail validation (for example ACM
`58:1--58:38` pages or an `ftp://` URL) as `bibtex-invalid-field`; the entry is
still imported without that field. Entries that cannot be valid (a citation key
with a space, comma, brace, quote, `#`, `%`, `~` or backslash, or no title) are
`bibtex-invalid-entry` errors and are skipped, and a syntax error stops
parsing after the entries before it.

The operation merges into the document's bibliography, or appends one (style
`ieee`) whose ID is derived from the BibTeX text, so a retried import is
idempotent. Existing keys are kept unless `onConflict: "replace"`; each
conflict is a `bibtex-key-conflict` diagnostic on the write result.

## Underleaf Markdown

Agents write and read academic documents in a compact Markdown dialect
instead of Plate JSON. Storage is unchanged: the persisted format stays V2
JSON, and Markdown is only an I/O codec at the edges. One parser
(`packages/document-export/src/underleaf-md-*.ts`, entry
`underleaf-markdown.ts`) serves three callers: the `insertMarkdown` and
`replaceWithMarkdown` operations, the web editor's paste handler, and the
reverse direction (`document read` compact).

| Surface | How |
|---|---|
| Read | MCP `underleaf_read` `document_read` with `format: "compact"`, CLI `underleaf document read --format compact`. Same pagination (by blocks), `revision`, `serverVersion` and `fileDigest` as the JSON read; the Markdown comes back beside that metadata, with `{#id}` on every block. |
| Write | Operations `insertMarkdown { markdown, afterId?, beforeId? }` and `replaceWithMarkdown { nodeIds, markdown }`; CLI `underleaf document write --target … --markdown file.md [--after ID \| --before ID \| --replace ID,ID…]`. |
| Web | Pasting the same Markdown into the editor yields the same blocks. A pasted ```` ```bibtex ```` fence merges into the document's existing bibliography. |

### Grammar

- **GFM:** headings, paragraphs, `**strong**`, `*emphasis*`, `~~strike~~`,
  `` `code` ``, links, bulleted, numbered and task lists (four spaces per
  nesting level), code fences, GFM tables (column alignment kept), quotes,
  `---`, footnotes `[^n]` / `[^n]: text`.
- **Math:** `$x^2$` is an inline equation. As in pandoc, an opening `$` must be
  followed by a non-space and a closing `$` must follow a non-space and not
  precede a digit, so prices such as `$5 and $10` stay text (`$2x + 1$` is still
  math). `$$` … `$$` is a display equation
  and may span lines (`\tag{}` is kept in the LaTeX). `$$x$$` on one line is
  accepted too.
- **Figures:** `![caption](url)`. **Tables:** a pandoc-style caption line
  `Table: caption {#tab-id}` directly before the table.
- **Block IDs:** a trailing `{#id}` sets the node's stable ID on a heading,
  paragraph, list item, quote, footnote definition, code fence (`` ```ts {#id} ``)
  and table caption line. For equations it goes on the closing `$$ {#id}` line
  (or alone on the next line); for images after the image or alone on the
  next line; for a rule on the next line. Blocks without one get generated IDs.
  Only top-level node IDs are addressable; nested ones (table cells, code
  lines, quote paragraphs) are regenerated on every parse, except inside an
  `underleaf` fence, which keeps the IDs written there (they must not collide
  with IDs already in the document). IDs are at most 256 characters; a longer
  `{#id}` stays text and a fence with a longer ID is kept as a code block.
- **Citations:** `[@key]`, `[@key, p. 4]` (locator), `[@a; @b]` (several keys),
  `@{weird;key}` for keys that are not plain `[A-Za-z0-9_:.-]` tokens (it
  works inside brackets too), `[@a; @b]{.prose}` for prose form with a locator
  or several keys. A **bare `@key`** outside brackets is a cross-reference
  (`ref`) when `key` is a node ID in the resulting document, including an ID
  defined in the same Markdown; otherwise it is a prose citation (`cite` with
  form `prose`). `-@id` is a reference that renders the number only. `@` inside
  code, math, URLs, e-mail addresses or after a backslash is never touched.
- **Bibliography:** a ```` ```bibtex ```` fence creates the single bibliography
  or merges into it with `parseBibtex` + `mergeBibliographyEntries` semantics
  (existing keys win). The info string may carry `{#id}`, `style=apa` and
  `title="References"`. Problems come back as `bibtex-*` diagnostics.
- **Callouts and columns** are fenced divs like theorems: `::: {.callout
  variant="tip" icon="💡" title="…"}` (body is text or blocks; one paragraph is
  stored as the callout's own text) and `::: {.columns}` holding one
  `::: {.column width="50%"}` per column. Video, audio, embed and toggle blocks
  are retired: the editor no longer makes them and agents are not told about them.
- **Everything else** (toc, page break, inline dates, styled marks such as colour or font, media with extra
  settings, a table without a header row, anything with extra properties):
  a fence holding one JSON node, written exactly as `document_read` prints it:

  ````
  ```underleaf
  {"id":"note-1","type":"callout","children":[{"type":"p","children":[{"text":"Careful"}]}]}
  ```
  ````

  The existing `<underleaf-* data-underleaf="…">` tags are still accepted on
  paste.

### Round-trip guarantee

`serialize` is self-verifying: every block is written as Markdown, the whole
page is parsed back, and any block that does not come back identical (apart
from nested IDs, implied list numbering and unchecked task state) is written
as an `underleaf` fence instead. A block whose `ref` points at an ID that does not
exist is such a case (Markdown would read `@id` back as a prose citation), so
it is kept as a fence rather than silently becoming a citation. So
`V2 → compact → V2` preserves every
block, every top-level ID and every nested node by value, and the output is
deterministic. Pasting is more conservative than agent writes about one
thing: in the editor a bare `@alice` stays text unless `alice` is a known
bibliography key or node ID, so pasted prose with @-mentions is not turned
into citations.

### Writing with operations

`insertMarkdown` and `replaceWithMarkdown` are expanded into the native
`insertNodes`, `removeNodes` and `importBibtex` operations before the pure
operation engine runs (the application layer has an injected
`expandOperations` port; `runtime-node` and the Cloudflare operations route
wire it). The receipt and the idempotency hash are those of the original
request.

- Generated IDs are `md-<fingerprint of operationId>-<n>`, so a retried
  operation writes byte-identical nodes.
- A `{#id}` already used elsewhere in the document is an `INVALID_INPUT`
  error that names the ID. `replaceWithMarkdown` may reuse the IDs of the
  nodes it replaces (that keeps references to them valid). `nodeIds` must be
  a contiguous run of top-level nodes (an unknown or nested ID is an
  `INVALID_INPUT` error naming it). A write is limited to 1,000,000
  characters and 12,000 lines, because Markdown parsing is super-linear in the
  number of lines.
- Conversion problems return as diagnostics on the new block IDs: unknown
  citation keys, `@ids` that are not nodes and not in the bibliography
  (`citation-unknown-key`), malformed `underleaf` fences
  (`markdown-fence-invalid`, the fence is kept as a code block),
  `markdown-duplicate-id`, `markdown-orphan-id`, and every BibTeX diagnostic.

### Measured size

The sample paper in the tests (`underleaf-md-sample.test-data.ts`): 28 blocks
including 5 headings, 9 paragraphs with marks and inline math, 5 list items,
3 display equations (one with `\tag`), a figure, a captioned table, a code
block, a quote, a footnote, 7 citations, 8 cross-references and a 5-entry
bibliography, with web-editor style UUID IDs. `packages/runtime-node/src/markdown/markdown.integration.test.ts`
reads it through the real runtime:

| Read | JSON | Compact | Ratio |
|---|---|---|---|
| CLI default output (indented JSON) | 21,360 chars | 4,565 chars | 4.7x |
| MCP text content (minified JSON) | 10,846 chars | 4,486 chars | 2.4x |

The compact figure includes the same revision, digest and settings metadata
as the JSON read. The ratio against minified JSON is smaller than 3x here
because prose, BibTeX and one UUID per block cost the same in both formats;
documents with more structure and less prose (lists, tables, inline nodes)
gain more.

## Templates

Templates are named publishing presets (`packages/document-core/src/publishing-templates.ts`),
listed by `underleaf presets list` / MCP `underleaf_read` `presets` and applied
with `presets apply --preset conference` / `apply_preset` (a plain
`setPublishing`; the web editor's "Template" submenu does the same).

| Template | Settings |
|---|---|
| `article` | `columns: 1`, 11pt, normal margins, line spacing 0.65, no justification, no chapter breaks, heading numbering removed (`headingNumbering: null` in the request; `setPublishing` never stores the null) |
| `conference` | `columns: 2`, 10pt, compact margins, justified, line spacing 0.55, `headingNumbering: "1.1"`; front matter floats across both columns (`place(top, scope: "parent", float: true)`) |
| `thesis` | `columns: 1`, 12pt, wide margins, justified, line spacing 0.8, `headingNumbering: "1.1"`, `chapterBreaks: true` (every h1 starts a new page) |

Every field is spelled out, so switching template never leaves the previous
layout behind. The new publishing fields are `columns` (1 or 2) and
`chapterBreaks`. `templates.contract.test.ts` compiles one document with
front matter, sections, equations, a figure, a table, theorem, lemma,
definition and proof, citations and a bibliography under each template, and
checks: no errors or layout warnings, ref and cite labels equal to the editor's
numbering, front matter spanning both columns on `conference` (by text
positions from pdf.js), a new page per chapter on `thesis`, and a
deliberately wide equation reported on its own block only.

## Web editor

People produce the same refs and citations as agents, without touching JSON,
and see the numbers the PDF will show.

- **Shared numbering.** `computeReferenceNumbering`
  (`packages/document-core/src/numbering.ts`, with citation formats in
  `citation-format.ts`) assigns every referenceable node its label by the
  renderer's rules, and `referenceNumbering` (`document-export/typst`) plugs in
  the renderer's own equation-conversion check, so the core package imports
  nothing from export.

  | Node | Rule |
  |---|---|
  | Figure (`img`, `mermaid`, `drawing`) | Numbered when captioned or referenced; one counter. An image without a source has no figure. |
  | Table | Same rule, own counter. An empty table has no figure. |
  | Display equation | `(1)`, `(2)`, … by default; with `equationNumbering: false` only referenced ones. `\tag{X}` shows `(X)` (`\tag*{X}` shows `X`) and, with numbering on, does not advance the counter. With numbering off a tag still advances it, as in Typst. An equation that falls back to raw LaTeX has no number and refs to it show `??`. |
  | Theorem-like block | amsthm: `theorem`, `lemma`, `proposition` and `corollary` share one counter; `definition`, `remark` and `example` each have their own; `proof` has none (a ref to it shows `??`). Refs read "Lemma 3", the number form just `3`. |
  | Heading | `headingNumbering` patterns `1`, `1.1`, `1.1.1`, `I`, `I.1`, `a`, `a.1`, with Typst's zero padding for skipped levels (`2.0.1`; pattern `1` gives `201`). Without numbering a ref reads `Section “Title”` (number form: the title). |
  | Citation | Numeric styles (ieee, vancouver, nature, american-physics-society, springer-basic) number by first citation; ACM numbers its alphabetical list. Group members sort by number, runs of three or more collapse (`1–3`), and the locator goes on the last-written key (`[2, p. 4]`; ACM `[3:p. 4]`; styles that drop it in the PDF drop it here). Author-date styles show `(Smith & Doe, 2020)`-style marks, approximating CSL: APA sorts by author, Harvard by year, Chicago and MLA keep key order. Unknown keys and missing bibliographies show `[?]`. |

  `numbering.contract.test.ts` compiles real documents with the Node Typst
  compiler and compares every ref and cite with the PDF text, across all
  heading patterns and both equation modes, tags, uncaptioned referenced
  figures and tables, callouts, columns, mermaid, an unconvertible equation,
  and every citation style.
- **Chips.** `ref` and `cite` nodes show their label ("Figure 2", "Equation
  (3)", "Section 2.1", "[3]", "[2, p. 4]", `??`/`[?]` in red) and update as
  the document changes. Numbering is computed once per change and shared by all
  chips (about 1.5 ms for 1,000 blocks and 1,700 chips, 12 ms the first time
  equations convert), and a document without refs or citations never computes
  it.
- **Pickers.** `/` Reference lists every referenceable block with its number
  and caption or title; the number shown is the one the block gets once
  referenced. Enter or a click inserts a ref; Shift+Enter or the "Number only"
  checkbox inserts the number-only form. `/` Cite and typing `[@` open a
  search over bibliography entries (key, authors, year, title) with a locator
  field and an "Author in text" (prose) toggle; click or Shift+Enter adds more
  sources, Enter inserts. Escape restores the typed `[@…` text. `[@` does not open in code (block or inline) or links. One undo removes an inserted ref or cite.
- **Bibliography editor.** The block lists entries with the citation number
  each will get (`–` when never cited), a title field, a style select, and an
  "N entries never cited" hint. Add and edit open a form with the schema's
  fields (more fields behind a toggle), validated by
  `BIBLIOGRAPHY_ENTRY_SCHEMA` with inline errors and a unique-key check; new
  entries suggest a key from the first author and year. Renaming a key rewrites
  every citation of it in the same undo step; deleting a cited entry asks for
  a second click and says how many citations become `[?]`. Import BibTeX and
  the JSON editor are still there (the JSON editor does not rewrite citations).
- **Typed math.** `$…$` and `$$` already turn into inline and display
  equations through the math plugin's input rules.

Known differences from the PDF: author-date marks are approximate; adjacent
`cite` nodes separated only by spaces merge and sort in the PDF but show as
separate chips; a `mermaid` or `drawing` that fails to render has no figure in
the PDF but is assumed to have one in the editor; citations inside footnote
definitions are numbered where the definition is written, the PDF numbers them
at the footnote mark.

## Theorem-like blocks

`theorem` is a V2 container element (like `callout`) for mathematical
statements. Its `kind` decides rendering and numbering, which follow amsthm's
usual setup:

| Kind | Header | Body | Counter |
|---|---|---|---|
| `theorem`, `lemma`, `proposition`, `corollary` | bold "Lemma 3 (Title)." | italic | **one shared counter** (Lemma 3 follows Theorem 2) |
| `definition` | bold "Definition 1 (Title)." | upright | own counter |
| `remark` | bold "Remark 1." | upright | own counter |
| `example` | bold "Example 1." | upright | own counter |
| `proof` | italic "Proof." (a `title` replaces the word: "Proof of Theorem 1.") | upright, ends with a right-aligned ∎ | unnumbered |

Counters run through the whole document and do not reset per section. The
header shares a line with a plain first paragraph (LaTeX style). The ∎ goes at
the end of the last paragraph, or on its own right-aligned line when the proof
ends in an equation or list.

In Typst a numbered kind is a `figure` whose `kind` is the counter group
(`ul-thm`, `ul-def`, `ul-rem`, `ul-ex`) and whose supplement is the word, so a
document-level show rule reduces the figure to its body while Typst still
counts and resolves `ref` ("Lemma 3"). `packages/document-core/src/numbering.ts`
applies the same counters so the editor shows the PDF's numbers;
`numbering.contract.test.ts` compares them, including blocks inside callouts
and columns. A proof cannot be a ref target: a ref to one is the usual
`reference-unsupported-target` error and renders as `??`.

Underleaf Markdown spells a theorem as a pandoc fenced div. `::: {.theorem
#thm-main title="Main result"}`, the body blocks (each may carry `{#id}`, and
those IDs are kept), then `:::`. The class is the kind, `title` is a JSON
string, and anything else in the braces leaves the line as text. Divs do not
nest in what the codec writes (a theorem containing a theorem stays an
`underleaf` JSON fence), though the parser accepts nesting with longer colon
runs.

In the editor, `/Theorem`, `/Lemma`, … insert one; its header shows the live
label with a title field and a kind selector, and the reference picker lists
numbered theorems like any other target. HTML export prints the same labels.
General Markdown export carries the node as an `underleaf-theorem` tag, like
toggles.

## Front matter

Title, authors, abstract and keywords are document settings, not blocks:
`publishing.frontMatter`, set with the existing `setPublishing` operation
(`underleaf publishing set`, MCP `set_publishing`) or the web editor's
"Front matter…" dialog in the document settings menu. Setting it replaces the
whole object (publishing merges shallowly).

```json
{ "frontMatter": {
  "title": "On Compact Things", "subtitle": "…", "date": "October 2026",
  "authors": [
    { "name": "Ada Lovelace", "affiliations": [0, 1], "email": "ada@example.org", "orcid": "0000-0002-1825-0097", "corresponding": true },
    { "name": "Alan Turing", "affiliations": [1] }
  ],
  "affiliations": ["University of Analytical Engines", "Institute of Computing"],
  "abstract": "Plain text; a blank line starts a new paragraph.",
  "keywords": ["compact", "things"]
} }
```

The schema is strict (`FRONT_MATTER_SCHEMA`,
`packages/document-core/src/front-matter.ts`) and every field is optional, so
old documents stay valid. Author `affiliations` are **zero-based** indexes into
`frontMatter.affiliations`; the PDF shows them as superscripts 1, 2, ….

Rendering (`typst/front-matter.ts`, all values through `typstWriter`):
centered title and subtitle, authors with superscript affiliation marks
(`*` for the corresponding author), the numbered affiliation list, one contact
line per author with an e-mail or ORCID, the date, then an indented
"Abstract." block and a "Keywords:" line. It prints at the start of the body.

**Front matter versus the cover page.** There is one title system with two
placements. The cover page (`publishing.coverPage`) stays a separate full page
(institution-style cover); front matter prints inline where the body starts.
When both are set, the cover uses front matter as its defaults: an empty cover
title, author, subject or date falls back to the front matter's title, author
names ("A, B and C"), subtitle and date. Explicit cover values always win.

Checks (`checkDocument` and every render, no block path):
- `front-matter-affiliation-range` (error): an author points past the
  affiliation list.
- `front-matter-abstract-empty` (info): keywords without an abstract.
- `front-matter-invalid` (error): the object does not match the schema (only
  reachable through hand-edited files, writes are validated); it is not
  rendered.

## Where agents see problems

- **One check, everywhere:** `checkDocument(content, publishing)` in
  `packages/document-export/src/document-check.ts` is pure, compile-free and
  takes milliseconds (about 20 ms warm and 40 ms cold for 1,000 blocks with inline and display math). It
  returns the agent `Diagnostic` shape (`code`, `severity`, `message`,
  `path: [blockId]`), at most 500, in a fixed order: schema, references and
  citations, equations, academic profile. Codes:

  | Code | Severity | Meaning |
  |---|---|---|
  | `schema-invalid` | error | The content fails the V2 schema (path is the top-level block when it has an ID) |
  | `reference-unresolved`, `reference-unsupported-target`, `citation-unknown-key`, `citation-without-bibliography`, `bibliography-duplicate` | error | Broken refs and citations |
  | `bibliography-unused-entries` | info | Entries never cited |
  | `equation-unconvertible` | error | An `equation` or `inline_equation` would fall back to raw text; the message names unsupported commands such as `\foobar` |
  | `academic-avoid` | info | A block type the academic profile says to avoid (callout, toggle, barchart, columns, drawing, media). It renders fine, so it is guidance, not a defect |

- **Every write:** `document_apply` / `document write` results carry the
  check's `diagnostics` (plus operation diagnostics such as BibTeX import
  problems, first). Local and cloud writes go through the same operation
  service, which receives the checker as an injected port.
  No render is needed.
- **Without writing:** `underleaf check --target …` (CLI, `--json` for
  JSON) and MCP `underleaf_read` action `document_check` return
  `{ target, revision, diagnostics }` for local files and cloud documents.
- **Every render:** the serializer reports exactly the check's diagnostics
  (same code, message and block) as validation diagnostics, so `render` and
  `check` never disagree; `code` is the check's code instead of
  `typst-validation`. Layout problems exist only after a render and come back
  as `typst-layout`.
- **Web preview:** the editor's PDF panel lists the same validation
  problems and layout warnings, each with a "Show block" button that selects
  and scrolls to its block. The browser compile queries the layout probes
  (the web compiler supports `query`, but only on a world that has compiled,
  so it uses `runWithWorld` and compiles again from Typst's cache). Academic
  profile notes are hidden in the panel; they are guidance for agents.
- **Capabilities:** the capability manifest (CLI/MCP) and the cloud agent
  prompt include an `academic` authoring profile. It lists the blocks to use,
  the blocks to avoid (callout, toggle, barchart, columns, media embeds), and
  the rules for refs and citations. It is defined once in
  `packages/document-core/src/authoring.ts`.

## Rendering contract

The renderer never emits Typst that can fail to compile because of
reference data. Typst aborts the whole document on an unknown citation key
or a reference to an unnumbered element, so:
- **Broken links render visibly instead.** Broken refs and citations render
  as a red `??` / `[?]` and are reported statically.
- **Labels are emitted only for referenced nodes.** A referenced image or
  table becomes a numbered figure even without a caption. A referenced
  equation is numbered even when `equationNumbering` is false.
- **Calls are closed off from the following text.** Every inline ref and
  citation call ends with `;`, so following prose such as `(left)`, `; see`
  or `[x]` stays text instead of continuing the Typst expression.

Block changes made in the same pass:
- Display equations are numbered `(1)`, `(2)`, … by default
  (`publishing.equationNumbering: false` turns this off). `\tag{}` replaces
  one number without consuming the counter, as in LaTeX. References format
  as "Equation (2)".
- Table captions sit above tables; figure captions stay below.
- Tables, code blocks and images carry width probes too (reported as
  `typst-layout` warnings on the block, in CLI, MCP and the web preview):
  a table whose columns cannot fit because of unbreakable words (the longest
  word per column plus cell padding, or an absolute `colSizes` width, summed
  against the column width), a code line wider than the column (raw blocks do
  not wrap), and an image with an explicit width wider than the column.
  Images are already scaled down to the page height, so height needs no probe.
  The web preview finds these through the same `<underleaf-layout-probe>`
  query as the equation probes (`src/lib/typst-layout-probes.ts` skips the
  query only for sources with no probe call: `ul-check-width`, `ul-check-table`
  or `ul-probe`). The warning for a table, code block or image ends with what
  to change. A code line is compared with the full column, inset included:
  80 characters fit a one-column article page, but not a two-column template or
  a thesis.
  Two-column templates make these the common case.
- Display equations carry a width probe (see
  `typst/layout-probes.ts`).

## Equation conversion

LaTeX goes through `tex2typst`. Any multi-letter identifier in its output
that Typst cannot resolve makes the equation fall back. An unknown name
would otherwise abort the entire document; `\lVert` did, before this change.

The identifier list is generated from the bundled compiler:

```sh
node scripts/typst/generate-math-scope.mjs
```

`equations.contract.test.ts` fails if the list and the compiler disagree.

Common commands the converter misses are rewritten first:
- `\lVert` / `\rVert`
- `\lvert` / `\rvert`
- `\stackrel`
- `\xrightarrow` / `\xleftarrow`

Bracketed matrices (`bmatrix`, `vmatrix`) used to be rejected by a bracket
check that counted the `[` in `delim: "["`. They now render.

The corpus test compiles about 70 common academic expressions in one
document. Today `\newcommand` is the only pinned fallback.

## Tests

- `packages/document-export/src/typst/references.contract.test.ts`: real
  compiles, with assertions on PDF text extracted by pdf.js. It covers
  numbering, citations, styles, the broken-link fallbacks, caption
  placement, injection through bibliography fields, and punctuation after
  refs.
- `packages/document-export/src/typst/numbering.contract.test.ts`: editor
  labels versus PDF text for every ref and cite (see Web editor).
- `packages/document-export/src/typst/equations.contract.test.ts`: the
  corpus, scope drift, and the validator.
- `packages/application-core/src/services/operations.test.ts`: reference
  diagnostics on writes and `importBibtex` create, merge, conflict and
  diagnostic behavior.
- `packages/document-core/src/bibtex.test.ts`: a 30-entry corpus of real
  export shapes (`bibtex-corpus.test-data.ts`) with exact mappings, key
  round-trips and malformed-input cases.
- `packages/document-export/src/typst/bibtex.contract.test.ts`: the corpus is
  cited and compiled with `ieee` and `apa`, and every entry reaches the PDF.
- `packages/document-export/src/underleaf-markdown.test.ts`,
  `underleaf-markdown.adversarial.test.ts`: grammar, escapes, fences, the
  sample paper round trip, and hostile input.
- `src/editor/export/underleaf-markdown-parity.test.ts`: the same Markdown
  through web paste and through `insertMarkdown` yields identical content.
- `packages/runtime-node/src/markdown/markdown.integration.test.ts`: compact
  reads, writes, idempotent retries, ID collisions and the size measurement.
- `packages/runtime-node/src/render/service.integration.test.ts`: a wide
  equation produces a `typst-layout` warning through the real render
  subprocess.

## Not done

- **Validation at write time.** Equation conversion is checked at render,
  not at write. `application-core` does not depend on the converter.

## Citation keys

A key is 1-128 printable ASCII characters and may not contain whitespace or any
of `, { } " # % ~ \`. Leading digits, `/`, `+`, `'`, `:` and `.` are allowed, so
ACM keys such as `10.1145/3290605.3300233` import unchanged. This is the set
verified to resolve end to end (`#cite(label("…"))` against the Hayagriva
bibliography) with the real Typst compiler; the contract test in
`packages/document-export/src/typst/bibtex.contract.test.ts` pins it.
