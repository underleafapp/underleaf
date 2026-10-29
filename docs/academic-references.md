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
  Targets can be headings, equations, figures (`img`, `mermaid`, `drawing`)
  and tables. A reference renders as "Figure 2", "Table 1", "Equation (3)" or
  "Section 2.1". `form: "number"` renders just the number. A reference to an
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

## Where agents see problems

- **Every write:** `document_apply` results carry `diagnostics` with `code`
  (`reference-unresolved`, `citation-unknown-key`, …) and `path: [blockId]`.
  No render is needed.
- **Every render:** the same issues come back as `typst-validation`
  diagnostics. Layout problems come back as `typst-layout`, and
  unconvertible equations as errors on their block.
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
- `packages/document-export/src/typst/equations.contract.test.ts`: the
  corpus, scope drift, and the validator.
- `packages/application-core/src/services/operations.test.ts`: reference
  diagnostics on writes.
- `packages/runtime-node/src/render/service.integration.test.ts`: a wide
  equation produces a `typst-layout` warning through the real render
  subprocess.

## Not done

- **Editor insertion UX.** Ref and cite chips render, and a bibliography can
  be inserted from the slash menu and edited as JSON. There is no picker for
  inserting a ref or cite yet; agents insert them through operations.
- **Browser compile path.** It doesn't read layout probes yet.
- **Validation at write time.** Equation conversion is checked at render,
  not at write. `application-core` does not depend on the converter.
- **Missing academic blocks:** theorem, lemma and proof blocks, a title
  block with authors and abstract, and two-column templates.
