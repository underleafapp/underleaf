# Contract blocks spike: `invoice_lines`

> **Superseded.** The invoice block was removed once the product focus moved
> to academic documents; see [academic-references.md](academic-references.md).
> The layout probes and the contract-test approach from this spike remain.

Goal: build one "contract block" end to end — a block whose props are data
only, whose layout the renderer owns, and whose limits are proven by tests —
and record every file it touched. That list is the spec for a generic
block-definition format.

## What the block is

```json
{ "type": "invoice_lines", "currency": "USD",
  "items": [{ "description": "Design work", "quantity": 10, "unitPrice": 120 }],
  "taxRate": 8.5, "children": [{ "text": "" }] }
```

Optional: `title`, `taxLabel`, `discount`. Totals are never supplied; they
are computed in integer minor units (half-up per line and once for tax) by
`computeInvoiceTotals`, and formatted without the host locale so every
surface prints the same strings.

## Files touched (32)

**The definition itself (new, 7):**

| File | Role |
|---|---|
| `packages/document-core/src/invoice-lines.ts` | Zod schema + tested limits, example, totals, formatting |
| `packages/document-export/src/typst/render-invoice.ts` | Typst renderer, responsive layout, layout probes |
| `packages/document-export/src/invoice-lines-table.tsx` | One HTML projection for editor preview, HTML and DOCX |
| `src/components/ui/invoice-lines-node.tsx` | Editor element: preview + schema-validated JSON data editor |
| `src/editor/features/invoice-lines/{static,interactive}.tsx` | Plate plugin wrappers |
| `packages/document-export/src/typst/invoice-lines.contract.test.tsx` | Layout contract tests |

**Registration (25 edits, ~95 lines).** These should collapse into one
registry entry:

| Concern | Files |
|---|---|
| Canonical V2 type + data schema + editable properties + discovery example | `document-core/src/schema.ts`, `document-core/package.json` |
| Custom-node definitions (**duplicated**) | `document-export/src/custom-node-definitions.ts`, `src/editor/document/custom-node-definitions.ts` |
| Markdown paste allowlist (**duplicated** regex) | `document-export/src/markdown-paste-heuristics.ts`, `src/editor/markdown-paste-heuristics.ts` |
| Typst contract + renderer table | `typst/contract.ts`, `typst/renderer-registry.ts` |
| HTML void set, headless HTML/DOCX kit | `html-node-metadata.ts`, `headless-editor-kit.ts`, `headless-static-elements.tsx`, `document-export/package.json` |
| Editor plugin registries (**positional** `[3]` index) | `static-node-registry.ts`, `interactive-node-registry.ts`, `editor-feature-descriptors.ts`, `node-definition-registry.ts`, `node-schemas.ts` |
| Insert UX | `slash-node.tsx`, `transforms.ts`, `icons.tsx` |
| Labels in secondary surfaces | `outline.ts`, `diff.ts`, `block-card-data.ts` |
| Agent guidance | `application-capabilities.ts` (required fields + example), `functions/api/agent/prompts.ts` (hand-written prose) |

Not touched, and not needed for this block: the runtime-node media pipeline
(`render/media.ts`, `render/service.ts`, `runtime.ts`). Charts rasterize to
PNG for HTML/DOCX; a table block does not.

Also not done: the desktop menu insert action (`desktop-menu-actions.ts`,
whose ids are pinned in `electron/menu.test.ts`).

## What the type system caught

One touchpoint: `NODE_PLUGIN_BINDINGS` is an exhaustive `Record` over
`CANONICAL_ELEMENT_TYPES`, so a missing binding fails `tsc`. Everything else
fails silently. A missed paste regex drops the block on paste, a missed slash
entry hides it, a missed outline case shows no label. A missed void entry
mis-parses HTML, and a missed capabilities entry leaves agents without a
documented example.

## What the contract tests found

Each item was found by rendering, not by reading code.

1. **Compiling without errors proves little.** The first version compiled
   cleanly on every paper size. A rendered A5 page showed the description
   column squeezed to one word, with the "Qty" header and the quantities
   drawn on top of the descriptions.
2. **Typst can report its own overflow.** `layout(size => measure(body))`
   compares a cell's natural width with the width it received and emits an
   invisible `metadata` probe when it doesn't fit. A second probe flags a
   description column narrower than 90pt. The compiler's `query` reads the
   probes back. This is a general mechanism, not specific to invoices.
3. **Lowering the limits did not fix A5.** A sweep showed that even modest
   values overflow at 221–278pt text width, because four columns don't fit
   there. The block now picks its own layout: four columns at 390pt and
   above, stacked rows below that. The renderer makes that choice, not props
   or the agent.
4. **Rows split across pages.** Start and end probes around each line item
   showed descriptions continuing on the next page, away from their amounts.
   Fixed with `set table.cell(breakable: false)`. A mutation run (removing
   that rule) confirmed the test fails without it.
5. **Smaller fixes:** Typst never breaks inside a word, so long tokens get
   zero-width break points. Quantity and price limits were lowered so 60
   lines at the maximum stay far below 2^53 minor units.

The contract suite (22 tests) now covers:
- schema rejections
- totals and rounding
- no overflow and no split rows at the schema maximums on A4, US Letter
  compact and A5 wide
- a 40-step sweep of page-boundary positions
- Typst injection through props
- byte-identical PDFs for identical props
- the invalid-data fallback with a block-scoped diagnostic
- HTML totals matching the Typst output
- Markdown round trip

## What a block definition needs (the spec)

Derived from the touchpoints above:

- `type`, editor label, slash keywords, icon
- data schema with tested limits; required fields and an example are
  derived from it
- `create()` default and contract fixtures (examples plus boundary cases)
- Typst renderer, plus the layout probes it emits
- HTML projection, reused for editor preview, HTML export and DOCX
- editor element; a generic schema-validated data editor was enough here
- Markdown tag, derived from `type`
- outline, diff and card labels, derived from the label plus a title field

Everything except the renderer, the HTML projection and the schema can be
generated from one entry.

## Layout diagnostics

Probes are shared, not invoice-specific.
`typst/layout-probes.ts` provides the Typst helpers any block can emit:
- `ul-probe`
- `ul-fit` (content wider than its cell)
- `ul-min-width` (region narrower than a minimum)
- `:start`/`:end` span markers

The same file holds `layoutProbeDiagnostics`, which turns raw probe values
into one warning per block and problem.

The Node render path wires them up:
- The compiler subprocess queries the probe selector after compiling and
  returns the values. Both sides of the IPC validate and cap them.
- The render service maps them to `code: "typst-layout"` with
  `path: [blockId]`.
- Render jobs already copy service diagnostics, so `underleaf render --json`,
  `jobs status` and the MCP render tools return them unchanged. The cloud
  agent's compile-result step also receives them.

An agent's check becomes: no `typst-layout` diagnostics, then done.

Example:
`{ code: "typst-layout", severity: "warning", path: ["squeezed"], message: "Content in \"description\" is wider than the space available on page 1; text may overlap." }`

## Open gaps

- The browser compile path (`src/editor/export/typst/compile-worker.ts`,
  web compiler) does not query probes yet, so the editor's PDF panel shows
  no layout warnings.
- No golden-image tests. Probes cover overflow and splits, not aesthetics.
- DOCX output for this block is untested beyond sharing the HTML component.
- Not yet exercised in the running app: the editor element, slash insert, or
  the JSON editor.
