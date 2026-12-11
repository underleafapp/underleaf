# Underleaf

A local-first document editor shipped as a desktop app (Tauri 2: macOS, Windows, Linux). The page is a Plate editor in React (`src/`, `packages/`); everything else is Rust (`crates/*`, `apps/tauri`). There is no hosted service and no browser version of the editor; `bun run dev` serves only the public website.

## Verify

`bun run typecheck`, then the tests you touched (`bunx vitest run <file>`), then `bun run test:tooling` (architecture, test tiers, repository rules). Rust: `cargo test -p <crate>`. CI runs everything else. Keep Vitest at two workers or fewer.

## Rules no check enforces

- **Storage**: a document is always stored as V2 Plate JSON (`src/editor/document/schema.ts`). Underleaf Markdown (`packages/document-export/src/underleaf-md-*.ts`) is only an I/O codec for agents and paste: never persist it, and keep that one parser. Every top-level node keeps a stable unique id.
- **One layout engine**: Typst (`crates/underleaf-typst`) lays out both the editor pages and the PDF. Don't add another print or pagination path, and fix drift in the converter (`convert.rs`), not with per-case patches in the page.
- **Two ports, one drawing**: figures drawn on both sides (terminal, charts, Mermaid) have a TypeScript drawing and a Rust port that must print the same bytes. Change both, then re-record the fixtures with the `crates/*/tests/gen-*.ts` script beside the Rust test. Fixtures whose generator imports the deleted TypeScript engine must be regenerated from an older checkout.
- **Settings live in one place**: document-wide look and layout controls go only in the side panel (`src/features/page-settings/`): Document tab for the whole document, Block tab for the block at the caret. A block's own text is edited in place on the page; other block data (diagram source, chart data, graph functions) in the floating `block-editor-popover.tsx`, never in a panel that pushes the page down. Controls drawn on the page carry `data-underleaf-ui`.
- **No styles surface**: the presets in `packages/document-core/src/theme.ts` (mirrored in `crates/underleaf-typst/src/theme.rs`) are only the base that a document's settings are stored against. Don't add a style gallery, saved styles or preset commands.
- **Exports**: documents leave as PDF (and `.uleaf`). The Markdown, DOCX and LaTeX serializers still in the tree are switched off; don't offer or document them. Enabling one means adding it to `RENDER_FORMATS` in `packages/contracts/src/render-formats.ts`.
- **Agents**: the MCP surface is a few action-based tools recorded in `crates/underleaf-mcp/assets/tools.json`. Add a capability as an action, and put long guidance in an `underleaf://guide/*` resource, not in tool descriptions.
- **Format specs** that name an institution must cite its public source in `source` and contain only rules stated there.
- **UI copy**: sentence case, never all caps; Phosphor icons at `size-4`; the design tokens and type scale in `src/index.css` (see `docs/design-system.md`).

## Shipping

The desktop app is the product: `bun run build:desktop` builds the pages and the app with `underleaf-mcp` beside it. A tag `vX.Y.Z` makes `.github/workflows/release.yml` build, smoke-test and publish the GitHub release that the install scripts and the in-app updater read. macOS builds are ad-hoc signed only, so ship through the install script and the updater, which never set the quarantine flag.
