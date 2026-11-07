# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

`AGENTS.md` (imported above) is the main reference for the stack, commands, architecture and conventions. Keep it as the single source of truth and update it rather than duplicating its content here. The notes below cover what it leaves out.

## Running one test

- One file: `bunx vitest run path/to/file.test.ts`. Filter by name with `-t "name"`.
- One tier only: `bunx vitest run --config vitest.tiers.config.ts --project <unit|unit-functions|unit-packages|contract|adversarial|pipeline|integration|integration-node> path/to/file.test.ts`.
- A new test file must match a tier in `TEST_TIERS.md` by its suffix (`.contract.test`, `.adversarial.test`, `-integration.test`, ...), or `scripts/check-test-tiers.mjs` rejects it. New pipeline tests also go in `vitest.pipeline.config.ts`.
- Keep Vitest at two workers or fewer (the dev machine has 8 GB).

## Workspace packages (`packages/*`)

Bun workspaces with no per-package scripts; all commands run from the repo root.

- `contracts`: runtime-neutral Zod schemas and error codes shared by every layer.
- `document-core`: pure document model and operations (authoring, numbering, bibliography, drawing shapes).
- `document-export`: headless Plate kit, the Underleaf Markdown codec, the print renderer (`src/print/`), DOCX and chart serialization.
- `application-core`: operation services and ports that `runtime-node` and the Pages Functions wire up.
- `live-room`: the Yjs room used by the `DocumentRoom` Durable Object and the local editor.
- `runtime-node`: the Node runtime behind the CLI and MCP (local files, history, render, cloud account, the `underleaf open` local editor server).
- `cli`: the `underleaf` command. Run from source with `bun packages/cli/src/bin.ts <command>` (e.g. `... mcp serve --root ./project`). Per-command help text and examples live in `packages/cli/src/help-commands.ts` (option wording in `help.ts`); the `underleaf guide` manual lives in `guide.ts` and `guide-reference.ts`. After changing the guide, run `bun scripts/generate-cli-guide.ts` to refresh `docs/underleaf-cli-guide.md` (a test checks they match).
- `mcp-server`: the MCP tool definitions (`src/tools/`). The tool list must stay under the token budget enforced by `tool-budget.test.ts`.

Dependency direction runs `src/contracts` → domain/editor services → runtime adapters → UI/routes (`docs/architecture-boundaries.md`). `bun run check:architecture` enforces it.

## CLI distribution

- `bun run build:cli-binary` builds a single executable with the web editor embedded; `bun run smoke:cli-binary` smoke-tests it. `bun run dist:cli` builds the tarball package.
- Releases go through `.github/workflows/cli-release.yml`, which publishes per-platform npm packages and then `underleaf`. macOS binaries are ad-hoc signed only, with no notarization.
- `.github/workflows/desktop.yml` is left over from a removed Electron app. No desktop app is planned.

## Known failures already on the branch

Before treating these as regressions from your change, check whether they were failing already:
- `bun run typecheck` reports missing `ws` types in `packages/runtime-node/src/live/file-session.ts`.
- `bun run check:architecture` flags `block-menu.tsx`, `use-document-persistence.ts` and `functions/api/live/*`.

## Previewing signed-in pages

Home (`/home`), trash and the editor need an account. With `bun run dev:frontend` running, `node scripts/preview-signed-in.mjs [/home /trash ...]` screenshots them with a fake signed-in user and sample documents (every `/api/*` call is answered by the script). Flags: `--empty`, `--width`, `--height`, `--out`, `--headed`. Set `CHROMIUM_PATH` if Playwright's own Chromium isn't installed.

## Database migrations

D1 migrations are numbered SQL files in `migrations/` (with `schema.sql` as the full schema). A new migration has to be applied to D1 before the code that needs it is deployed.
