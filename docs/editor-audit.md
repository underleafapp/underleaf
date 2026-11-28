# Markdown editor audit — 52 verified regressions

This audit fixes 52 reproducible bugs and inconsistencies in Markdown import/export, clipboard handling, editor commands, and inline AI editing. Each entry below failed against the original implementation before its fix. Some entries share a root cause and implementation; this is a count of observable regressions, not 52 independent patches.

The persisted document remains the V2 Plate value. Markdown is still an import/export boundary. No schema migration or architecture-baseline exception was needed. The follow-up declares the already-installed KaTeX version (`0.16.22`) as a direct dependency so rendering can load independently of Plate's barrel imports.

| Area | Regression test file | Confirmed failures |
| --- | --- | ---: |
| Clipboard syntax and math | `src/editor/markdown-audit.test.ts` | 13 |
| Markdown codec | `src/editor/export/codec-audit.test.ts` (M cases) | 9 |
| Shared export representation | `src/editor/export/codec-audit.test.ts` (I cases) | 8 |
| Block commands | `src/components/editor/transforms-audit.test.ts` | 8 |
| Paste insertion | `src/editor/markdown-paste.test.ts` (P cases) | 8 |
| Inline AI editing | `src/editor/ai/transforms-audit.test.ts` | 6 |
| **Total** | | **52** |

The H06 inline-code classification check already passed before this audit and is not counted. A05 is additional coverage for keeping generation anchored when the caret moves; it is not counted in the confirmed-failure total.

| # | Test | Reproduction / original failure | Fix |
| ---: | --- | --- | --- |
| 1 | H01 | A fenced JavaScript import was rejected as executable MDX. | Mask opaque Markdown spans before ESM detection. |
| 2 | H02 | An opening brace in code caused safe content to be rejected when MDX fell back on ordinary prose. | Ignore code braces during recovery checks. |
| 3 | H03 | An example JSX tag in inline code was treated as unfinished live JSX during recovery. | Ignore code tags during recovery checks. |
| 4 | H04 | An expression-valued callout attribute bypassed the paste syntax guard. | Reject expression and spread attributes in extensions. |
| 5 | H05 | Arbitrary `underleaf-*` tags were accepted although the codec cannot restore them. | Restrict extension names to supported node types. |
| 6 | H07 | A header path in inline code was classified as a destructive MDX recovery hazard. | Ignore opaque code in hazard detection. |
| 7 | H08 | Adding an autolink hid a separate source-path hazard elsewhere in the paste. | Exclude individual autolinks rather than the entire payload. |
| 8 | H09 | Repairing boxed math removed the preceding space or opening parenthesis. | Replace only the matching duplicate, preserving its boundary. |
| 9 | H10 | Math repair rewrote four-space-indented code. | Determine opaque code spans from Markdown syntax. |
| 10 | H11 | A short tilde run prematurely ended a longer code fence during math repair. | Respect the parser's fence boundaries. |
| 11 | H12 | A longer closing backtick fence left later prose incorrectly protected from math repair. | Respect valid longer closing fences. |
| 12 | H13 | An escaped backtick incorrectly disabled math repair for following prose. | Treat escaped delimiters as prose. |
| 13 | H14 | An unmatched backtick incorrectly disabled math repair for the rest of the paste. | Protect only actual inline-code spans. |
| 14 | M01 | Encoded custom tags in fenced and inline code became internal tokens; HTML normalization also changed code bytes. | Protect code during tokenization and HTML-to-JSX conversion. |
| 15 | M02 | Invalid encoded custom JSON silently disappeared on import. | Preserve invalid payloads as literal text; also cover invalid/empty base64. |
| 16 | M03 | Adjacent custom block tags merged into a paragraph of internal tokens. | Restore each token independently. |
| 17 | M04 | A custom block could import malformed descendant leaves that failed V2 persistence validation. | Check tree bounds and validate the complete decoded fragment before restoring it. |
| 18 | M05 | `<callout type="img">` changed the parsed element into an image. | Assign the canonical type after imported attributes. |
| 19 | M06 | A normal bullet following a task inherited task-list formatting. | Compute list style per item, including nested lists. |
| 20 | M07 | GFM table alignment disappeared on import and export. | Read column alignment onto cell paragraphs and serialize it back. |
| 21 | M08 | Markdown link tooltip titles were dropped. | Preserve link title metadata in both directions. |
| 22 | M09 | Fenced-code metadata such as a filename was dropped. | Preserve the fence metadata field in both directions. |
| 23 | I01 | Export canonicalization flattened formatted image captions and caption links. | Retain rich caption content alongside plain caption text. |
| 24 | I02 | Code-line IDs were discarded at the shared codec boundary. | Preserve the original code-line representation. |
| 25 | I03 | Code-line metadata and marked code leaves were flattened away. | Carry code-line attributes and leaf marks through the representation. |
| 26 | I04 | A distinct image preview URL was overwritten with the full image URL. | Preserve the preview independently. |
| 27 | I05 | An empty code block canonicalized to an uneditable empty child array. | Supply one empty code line. |
| 28 | I06 | Circle, square, and task lists were classified as ordered lists. | Recognize unordered styles explicitly. |
| 29 | I07 | A quote containing inline text and a link split the link outside its paragraph. | Group inline elements with adjacent quote text. |
| 30 | I08 | Non-finite numbers crossed a boundary documented as JSON-safe. | Exclude non-finite metadata values. |
| 31 | T01 | Roman/alphabetic ordered list styles appeared as bullets in block-type controls. | Use the list plugin's ordered-style predicate. |
| 32 | T02 | Converting an explicit block to code changed the caret's block instead. | Select the requested block before invoking the code transform. |
| 33 | T03 | A missing explicit block path silently fell back to modifying the current selection. | Make a missing explicit target a no-op. |
| 34 | T04 | Custom insertion inside a quote/table could append at the document end. | Anchor to the enclosing top-level container. |
| 35 | T05 | Changing list style reset nested items to depth one. | Preserve the existing indentation. |
| 36 | T06 | Converting a list to a paragraph left numbering/restart metadata behind. | Remove numbering metadata with list formatting. |
| 37 | T07 | Quoting a single block selection changed the caret's block instead. | Pass the selected block's path into the quote transform. |
| 38 | T08 | Moving an expanded text selection moved only its anchor block. | Move every intersected top-level block, respecting an endpoint at the next block's start. |
| 39 | P01 | Parameterized Markdown MIME types were detected but read using the wrong clipboard key. | Read the actual offered MIME key, retaining the plain-key fallback. |
| 40 | P02 | Native Slate fragments carried in HTML attributes were intercepted and lost native semantics. | Recognize embedded native fragment markers. |
| 41 | P03 | Paste into a non-editable embedded control could change the editor document. | Respect the target's nearest contenteditable boundary. |
| 42 | P04 | Pasting Markdown into an inline-code leaf created document blocks. | Treat inline-code marks as literal source contexts. |
| 43 | P05 | A delayed math fallback pasted at a newly moved caret. | Use the captured selection for both math success and fallback paths. |
| 44 | P06 | Inserting a preceding block during a delayed paste sent content to the wrong block. | Track the target with a live Slate range reference. |
| 45 | P07 | Removing the target during a delayed paste redirected content into another block. | Cancel insertion when the tracked target no longer exists. |
| 46 | P08 | Explicit Markdown MIME containing one heading was treated as ambiguous plain text. | Allow explicit Markdown to bypass the multiline heuristic, retaining validation. |
| 47 | A01 | AI replacement deleted trailing text twice (`abcDEFghi` → `abcX`). | Replace the selected range once (`abcXghi`); use fragment insertion for rich results. |
| 48 | A02 | Inserting a block during an AI request caused a rewrite of the wrong paragraph. | Track the selection through Slate operations. |
| 49 | A03 | Deleting an AI target allowed the response to overwrite a surviving paragraph. | Cancel invalid targets and refuse to overwrite changed selected text. |
| 50 | A04 | “Generate below” split the paragraph at the caret. | Insert after the captured top-level block. |
| 51 | A06 | A non-string AI response was accepted and passed to string/editor operations. | Validate response result type before editing. |
| 52 | A07 | AI-generated custom nodes could reuse existing document and descendant IDs. | Freshen incoming element IDs against every live document ID. |

Async selection references are released on success, cancellation, and failure. Fresh-ID allocation visits editor elements and identified text leaves, leaving opaque custom-node metadata intact. The added codec tests also run in the focused Markdown → Typst/PDF pipeline suite.

The full-suite review also found a pre-existing font-test flake: identical PDF layouts hashed differently when compilation crossed a second boundary because creation/modification timestamps differed. The font test now disables document timestamps. This test-only correction is not included in the 52 editor findings.

## Follow-up fixes

The continuation addresses startup cost and additional editor edge cases:

- Clipboard detection and conversion load on paste. The capture adapter owns the event synchronously, snapshots clipboard flavors before they expire, tracks the original target, and preserves native HTML/file/Plate handling. Single-line inline Markdown still converts; ambiguous multiline prose remains literal.
- Code grammars load when a code block renders. Equation typesetting loads when an equation renders, with source visible during loading or failure. The terminal loads only when opened on desktop. The Markdown plugin remains on the static codec surface, with clipboard conversion using that codec.
- Calendar controls, embedded posts, floating-toolbar buttons, slash/footnote menus, media placeholders, and image compression load when used. Deferred Plate elements preserve their live children, block/inline semantics, IDs, and selection while loading; a real-editor integration test edits text during that transition.
- Inline equations now use inline KaTeX layout and span elements in the editor and HTML output; block equations retain display layout. HTML export preserves escaped literal source instead of decoding it into markup or corrupting quoted attributes.
- Code copy feedback waits for a successful clipboard write, restarts its timer on repeated copies, and clears timers on unmount. Read-only code blocks no longer expose the mutating format action.
- Incoming text-leaf IDs are freshened alongside element IDs, preventing collisions with existing document nodes while preserving IDs inside custom metadata.
- Async selection capture validates points, handles ref/path-query races, and releases references once. Malformed initial selections retain best-effort clipboard compatibility; removed valid targets cancel the pending edit.
- Completed code-run output is replayed after terminal initialization, including runs that finish before the terminal loads. Changing themes updates the existing terminal instead of clearing its buffer and restarting the process.

Additional tests cover clipboard expiration and lazy-load failure, caret movement and target deletion, read-only transitions, native file handling, equation-render races, copy feedback, incoming leaf identities, selection API races, and terminal initialization/theme behavior. The original 52-case tally above remains the first-pass evidence set.

## First-pass verification

- `bun run typecheck`: passed for renderer, Electron, and Cloudflare Functions.
- `bun run test:run`: **3,829 tests passed in 421 files**. Includes 60 added regression/compatibility tests and the updated real-editor persistence test.
- `bun run test:pipeline`: **256 tests passed in 8 files**, including real Typst/PDF checks.
- `node scripts/check-test-tiers.mjs`: passed; every test is classified.
- `bun run check:architecture`: passed against the unchanged baseline; no import cycles.
- `bun run build`: passed.
- `git diff --check`: passed.
- `bun run check:bundle`: existing failure, independently verified with an isolated build of untouched `HEAD` (`2cb3ea36`) using the same installed dependencies and build environment. The editor gate measures **1,188.3 KiB before** and **1,187.9 KiB after**, against a **701.0 KiB** budget. These changes reduce the measured size by **396 bytes**. The budget and baseline were not changed.

Validation used the real Plate editing engine and the repository's automated rendering/export suites. No claim of a manual browser walkthrough is made.

## Follow-up verification

- `bun run typecheck`: passed for renderer, Electron, and Cloudflare Functions.
- `bun run test:run --maxWorkers=1 --testTimeout=15000 --hookTimeout=30000`: **3,944 tests passed in 435 files**. A single worker limits memory use; the timeout overrides accommodate cold module transformation in the complete suite.
- `bun run test:pipeline`: **258 tests passed in 8 files**, including real Typst/PDF compilation, after the HTML-export and inline-math fixes.
- Focused loading/editor/compression checks: **57 tests passed in 4 files**, including both real-editor deferred-element transition cases.
- `node scripts/check-test-tiers.mjs`: passed; all 435 test files are classified across six tiers.
- `bun run check:architecture`: passed against the unchanged baseline; zero import cycles.
- `bun run build`: passed.
- `bun run check:bundle`: **passed**. Initial editor JavaScript is **686.3 KiB gzip**, below the existing **701.0 KiB** limit; the shell is **163.9 KiB** and global CSS is **48.9 KiB**. The first-pass bundle failure above is resolved. Neither bundle budgets nor architecture/bundle baselines were changed.
- The built editor's static import graph excludes Markdown parsing, syntax grammars, KaTeX, xterm, calendar/post rendering, image compression/file picking, and the deferred menu/button components. Both emitted KaTeX chunks were imported directly and verified to render fractions and square roots as inline/display HTML with MathML, without rendering errors.
- `git diff --check`: passed.
