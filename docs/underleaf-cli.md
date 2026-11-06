# Underleaf from a terminal or Codex

This page is the maintainer reference (distribution, release, deployment, internals). The user manual is [underleaf-cli-guide.md](underleaf-cli-guide.md), the same text as `underleaf guide all`.

Underleaf's website, CLI and MCP tools use the same native V2 document format. Use cloud targets for saved website documents, file targets for local work, and the browser connection for an open editor's unsaved content. Local work stays on your computer until you explicitly push it or import it into a cloud draft.

## Install, set up and update

```sh
# macOS and Linux (glibc)
curl -fsSL https://underleaf.xyz/install.sh | sh
# Windows (x64)
powershell -c "irm https://underleaf.xyz/install.ps1 | iex"
# Any platform with Node 18+
npm install -g underleaf && underleaf setup
```

The install scripts download the platform package from npm, check it against the registry's sha512 checksum, install it to `~/.underleaf/bin` (Windows: `%USERPROFILE%\.underleaf\bin`), add that folder to `PATH`, and run `underleaf setup`. `UNDERLEAF_VERSION`, `UNDERLEAF_INSTALL_DIR`, `UNDERLEAF_NO_MODIFY_PATH=1`, `UNDERLEAF_NO_SETUP=1` and `UNDERLEAF_NPM_REGISTRY` change that.

`underleaf setup` connects every supported agent it finds on `PATH` (Claude Code, Codex): it registers the MCP server at user scope with the home directory as its root (`--root` changes it) and installs the Underleaf skill. One agent failing does not stop the others. Run it again after installing an agent. `underleaf setup --tools core` (or `UNDERLEAF_TOOLS=core` for the install scripts) registers the smaller core tool set instead: document, apply, read, render and history, about half the tool definitions, but it leaves out import, templates, cloud push/pull, assets and render jobs over MCP. All tools stays the default; in benchmarks core saved almost nothing. The landing page's agent prompt asks the user to choose.

`underleaf update` installs `underleaf@latest` the way this copy was installed: an npm install runs `npm install -g underleaf@<version>`; an install-script copy downloads the new executable, verifies the checksum and that it reports the expected version, then swaps it in. Afterwards it refreshes the skills already installed (`underleaf setup --skills-only`). `underleaf update --check` only reports. Interactive commands print a one-line notice when a newer version exists, checked at most once a day with a short timeout; `UNDERLEAF_NO_UPDATE_CHECK=1` (or `CI`) turns that off. `underleaf version --json` reports the version, install method and platform package.

### Publishing a release

Push a tag `cli-vX.Y.Z` (or run the **CLI release** workflow by hand; it defaults to a dry run). The workflow builds the executable on macOS ARM64, macOS x64, Linux x64, Linux ARM64 and Windows x64, ad-hoc signs the macOS builds, smoke-tests each, then publishes `underleaf-<os>-<cpu>` packages followed by `underleaf` with npm provenance. A version with a prerelease suffix goes to the `next` tag. It needs the repository secret `NPM_TOKEN`, an npm automation token allowed to publish `underleaf` and `underleaf-*`. Re-running skips packages already published. The install scripts and `underleaf update` only work once a first version is on npm.

## Build the single-file binary

`bun run build:cli-binary` writes one self-contained executable to `dist-cli-binary/underleaf` (`underleaf.exe` on Windows). It holds the Bun runtime, the CLI and MCP server, the local editor that `underleaf open` serves (with its offline Typst engine and fonts), the Typst compiler, the canvas, keychain and image libraries, the fonts, English OCR data and the Mermaid bundle, so installing it means copying one file onto your `PATH`:

```sh
bun run build:cli-binary
install -m 755 dist-cli-binary/underleaf ~/.local/bin/underleaf
underleaf doctor --json
```

Build on the platform you ship for: the binary embeds the native addons installed in `node_modules`, so each target (macOS ARM64, macOS x64, Linux x64, Windows x64) needs its own build, the same as `dist:cli`. Pass `--target bun-linux-x64-musl` (or another Bun target) only when that target's native packages are installed. `build:cli-binary` runs the website build first, because the local editor is embedded; a bare `bun scripts/build-cli-binary.mjs` without `dist/` warns and leaves `underleaf open` unavailable. The binary is about 210 MB on Linux x64, half of it the Bun runtime. Large embedded files (the editor, fonts, libvips, the Typst WebAssembly engine) are stored gzip-compressed; pass `--sourcemap` to embed sourcemaps (about 18 MB more). On first use it extracts the fonts, the libvips image library and the Typst engine into `UNDERLEAF_CACHE_DIR` (default: the platform cache directory, under `underleaf/standalone/`); later runs reuse that copy.

Typst runs as WebAssembly, the same engine as the editor preview, so the CLI, MCP server and editor produce the same PDF. Renders go to a warm compile server: a background process that keeps the engine and fonts loaded, listens on a user-private socket in the temp directory, and exits after 5 idle minutes (`UNDERLEAF_TYPST_SERVER_IDLE_MS`). The first render after it starts takes about half a second longer; later ones skip that cost. A render that times out or is cancelled kills the server, and the next render starts a fresh one. Set `UNDERLEAF_TYPST_SERVER_DISABLED=1` to compile each document in its own short-lived process instead. PDFs are always tagged, so the `pdfTags: false` render option is rejected, and only the bundled fonts are used (no system fonts). Mermaid still needs a Chromium-based browser exactly as described below. `bun run smoke:cli-binary` exercises a built binary end to end (edit, PDF and PNG render, HTML/DOCX/PNG/PDF import, MCP) in a disposable home and cache. Released macOS builds are ad-hoc signed and not notarized; installs through npm, `install.sh` or `underleaf update` carry no quarantine flag, so Gatekeeper does not block them. A binary downloaded through a browser would be blocked, so do not offer one for download.

## Install the internal build

Build an artifact with `bun run dist:cli`. The first verified target is macOS ARM64; other targets must pass their own artifact checks before distribution. The archive includes its own Node runtime, Typst compiler, fonts, and English OCR data. You do not need to install Node or open a browser to render local documents. Mermaid diagrams need a Chromium-based browser for text layout: Underleaf uses an installed Google Chrome or Microsoft Edge, and otherwise downloads Playwright's headless Chromium shell (about 200 MB on disk) into the user cache the first time a diagram is rendered. Rendered diagrams are cached by source, theme and Mermaid build, so unchanged diagrams render without a browser. Set `UNDERLEAF_CACHE_DIR` to move that cache.

Verify the downloaded archive against its published SHA-256 checksum before extracting it. Inside the extracted directory, run:

```sh
./install.sh
export PATH="$HOME/.local/share/underleaf/bin:$PATH"
underleaf doctor --json
```

Add that PATH setting to your shell configuration once. A custom location supports spaces and Unicode:

```sh
./install.sh --prefix "/path/to/Underleaf"
```

An update uses the same installer and prefix. Each release is verified before activation. Existing processes retain their version; new commands use the active version. Restore the previous version with the installed runtime:

```sh
~/.local/share/underleaf/bootstrap/node ~/.local/share/underleaf/manage.mjs rollback
```

Use the installed bootstrap runtime to inspect versions or uninstall program files:

```sh
~/.local/share/underleaf/bootstrap/node ~/.local/share/underleaf/manage.mjs status
~/.local/share/underleaf/bootstrap/node ~/.local/share/underleaf/manage.mjs uninstall
```

On Windows, uninstall schedules cleanup after the bootstrap process exits (the runtime executable cannot delete itself while Windows is using it) and prints a temporary JSON status-file path. A `completed` status means the owned program files were removed; a `failed` status includes the cleanup error. Uninstall preserves documents, profiles, credentials and unrelated files. Revoke the connection in website Settings → Agent connections if you also want to stop cloud access. There is no automatic update download or public package-manager release yet.

```powershell
& "$HOME\.local\share\underleaf\bootstrap\node.exe" "$HOME\.local\share\underleaf\manage.mjs" uninstall
```

## Connect Claude Code

```sh
underleaf connect claude --root ~/Documents
underleaf connect claude --check --json
```

This registers the server at Claude Code's user scope, so it loads in every folder (a plain `claude mcp add` defaults to local scope and only loads in the folder it ran from). It replaces an earlier user-scope entry and installs the Underleaf skill at `~/.claude/skills/underleaf/SKILL.md`; pass `--no-skill` to skip it. `--check` reports the scope and warns when a project-only registration would shadow it. `--remove` removes both the registration and the skill.

## Connect Codex

```sh
underleaf connect codex --root ~/Documents
underleaf connect codex --check --json
```

`--root` expands a leading `~` even when quoted. If `claude` or `codex` is not on `PATH`, the command names the missing executable.

The registered MCP server uses the bundled runtime and the selected project root. It provides document editing, publishing settings, assets, templates, history, import reviews, render jobs and copies between project files and the cloud. Other MCP clients can start `underleaf mcp serve --root /path/to/documents` over stdio. MCP stdout contains protocol messages only. The Claude Code skill is optional guidance; the MCP tools and `underleaf://guide/*` resources are self-describing. The agent client controls approval prompts for MCP writes independently of Underleaf. Authorize this server for your intended document work in that client; registration does not weaken the client’s global approval policy. MCP is the preferred connection when the agent’s shell sandbox cannot launch the bundled native rendering helpers.

### MCP tools

The MCP `tools/list` is kept under 8,000 estimated tokens (enforced by `packages/mcp-server/src/tool-budget.test.ts`). Each tool takes a required `action` (except `underleaf_render`); per-action fields (with enum values and literal constants) are listed in the tool description, every call is validated strictly, and a rejected call names the fields its action expects. Long guidance is served as resources: `underleaf://guide/operations` (workflow, targets, revisions, operation catalog) and `underleaf://guide/academic` (generated academic authoring profile).

| Tool | Kind | Actions |
|---|---|---|
| `underleaf_read` | read-only (`readOnlyHint`) | `capabilities`, `operation`, `node_schema`, `fonts`, `formats`, `presets`, `account_overview`, `document_list`, `document_read`, `document_link`, `document_publishing`, `document_variables`, `receipt`, `asset_list`, `history_list`, `history_read`, `history_diff`, `template_list`, `template_read`, `import_preview`, `import_read`, `job_status`, `job_wait`, `artifact_read`, `auth_profiles`, `auth_status` |
| `underleaf_document` | mutating | `create`, `rename`, `duplicate`, `star`, `trash`, `restore`, `delete` |
| `underleaf_apply` | mutating | `operations`, `set_publishing`, `set_variables`, `apply_preset` |
| `underleaf_render` | mutating (starts a job) | start a render/export job (no action) |
| `underleaf_job` | mutating | `cancel` |
| `underleaf_artifact` | mutating (writes a file) | `export` |
| `underleaf_asset` | mutating | `read` (saves bytes to a file), `add`, `replace`, `remove` |
| `underleaf_history` | mutating | `snapshot`, `restore` |
| `underleaf_template` | mutating | `save`, `apply`, `publish`, `delete`, `upvote` |
| `underleaf_import` | mutating | `start`, `commit` |
| `underleaf_copy` | mutating | `to_cloud`, `to_file` |
| `underleaf_auth` | mutating | `begin`, `complete`, `cancel`, `logout`, `set_default_profile` |

Every read-only action lives in `underleaf_read`, so clients that prompt on mutating tools never prompt for reads. Mutating tools are marked `destructiveHint` when any of their actions deletes, overwrites or revokes.

For cloud work, sign in once with `underleaf auth login`. Development deployments can specify `--api-url http://localhost:5173 --profile development`. Follow the displayed verification URL and approve the named connection. Noninteractive calls return a login handle; finish with `underleaf auth complete --login-id HANDLE`. Credentials are shared by CLI and MCP through the OS credential store. Profiles select an account and API origin; do not copy secrets into agent prompts. The standard login request includes a separate `account:read` permission for `underleaf account overview --profile default --json`, which returns the plan, bounded AI usage, and links to settings, usage, billing, and agent connections. Payment authorization remains in the normal website flow.

## Create, inspect and render locally

```sh
underleaf documents create --root "/path/to/documents" --title "My report" --json
# Set TARGET to the exact target path returned by create.
TARGET="file:/path/to/documents/RETURNED_FILENAME.underleaf"
underleaf document read --root "/path/to/documents" --target "$TARGET" --json
underleaf schemas get --node-type barchart --json
underleaf render --root "/path/to/documents" --target "$TARGET" --out "/path/to/documents/report.pdf" --json
underleaf preview --root "/path/to/documents" --target "$TARGET" --pages 1 --wait --json
```

Use the exact returned target path; filenames are generated from the title and identity. Blank creation uses `--root`; `--out` is available only with `--from` for a local import. Use `<command> --help --json` to inspect exact flags and revision requirements. Reads are paginated and include a revision. Local editing uses `document apply --target "$TARGET" --root /path/to/documents --operations operations.json --file-digest FILE_DIGEST --operation-id ID`, with the `fileDigest` returned by the last read. Cloud edits instead require both `--expect-revision REVISION` and `--expect-version VERSION`. The operations file is an array of native operations, discoverable through `capabilities` and `schemas get`. Reuse an operation ID only to retry the same request. A stale revision returns a conflict without overwriting newer content. Apply a named publishing preset through the same revision-checked native operation path with `presets apply --target "$TARGET" --root /path/to/documents --preset compact --file-digest FILE_DIGEST --operation-id ID`; `presets list` reports the available IDs, margin and column settings: `compact`, `normal`, `wide` and the page templates `article`, `conference` (two columns, 10pt) and `thesis`.

Read and write in the compact Underleaf Markdown dialect instead of Plate JSON. `document read --target "$TARGET" --root /path/to/documents --format compact` prints the same metadata as the JSON read (`revision`, `fileDigest` or `serverVersion`, `offset`, `returned`, `total`, `nextOffset`) followed by the Markdown, with a `{#id}` on every block; paging with `--offset`/`--limit` works by blocks, exactly as for JSON. With `--json` the Markdown is a `markdown` string in the result instead. Write with `document write --target "$TARGET" --root /path/to/documents --markdown section.md [--after ID | --before ID | --replace ID,ID,…] --file-digest FILE_DIGEST --operation-id ID`: by default the blocks go at the end of the document, `--after`/`--before` anchor them, and `--replace` swaps a contiguous run of top-level nodes. It uses the same revision flags and operation-ID rules as `document apply`, and agents can send the same `insertMarkdown` / `replaceWithMarkdown` operations through `document apply` or MCP `underleaf_apply`. A `{#id}` that already exists elsewhere is rejected naming the ID; unknown citation keys, bad `underleaf` fences and BibTeX problems come back as `diagnostics` on the new blocks. The grammar is in `docs/academic-references.md` and in the MCP resource `underleaf://guide/academic`.

Check a document without writing or rendering with `check --target "$TARGET" --root /path/to/documents --json`. It returns `{ target, revision, diagnostics }` for local files and cloud documents, where each diagnostic has `code`, `severity`, `message` and `path: [blockId]`: schema problems, broken refs and citations, equations that would fall back to raw text (`equation-unconvertible`), and blocks outside the academic profile (`academic-avoid`, info). The same diagnostics come back with every write and every render; MCP agents use `underleaf_read` action `document_check`. Layout problems exist only after `render`.

Import BibTeX into the document's single bibliography (created with style `ieee` when absent) with `bibliography import --target "$TARGET" --root /path/to/documents --bibtex refs.bib --file-digest FILE_DIGEST --operation-id ID`, using the same revision flags and operation-ID rules as `document apply`. `--on-conflict skip` (the default) keeps existing entries with the same key and reports each one; `replace` overwrites them. `--bibliography-id ID` targets a specific bibliography block. The result's `diagnostics` list unmapped BibTeX fields (`bibtex-unmapped-field`), skipped invalid entries (`bibtex-invalid-entry`), and key conflicts (`bibtex-key-conflict`). Agents can send the same `importBibtex` operation through `document apply` or MCP `underleaf_apply` with action `operations`.

Render without `--wait` or `--out` returns a durable job ID immediately. `jobs status --job-id ID` works after the original command exits or MCP reconnects. `jobs cancel --job-id ID` stops local work. Save a returned artifact with `jobs artifact --artifact-id ID --out /path/to/output.pdf`. Captured document revisions, asset hashes, compiler and fonts are recorded in provenance. Supported exports are PDF, page PNGs, Typst, HTML, Markdown and DOCX; format diagnostics describe any unsupported representation. Every format, DOCX included, works offline for local files with no account. DOCX exports of cloud documents use the account's weekly quota, matching the website.

## Showing documents to a person

`underleaf open --root ./project --target "file:report.underleaf"` opens a local file in the local editor and keeps running. The editor is served from your computer on `127.0.0.1` (no account, no network; images you add are saved beside the file in `report.assets/`). While it runs, every change in the editor is written to the file, and outside changes to the file, including other CLI writes, appear in the editor. Press Ctrl+C to end the session; the file keeps its last saved content. MCP clients use `underleaf_document` action `open` (end it with `close_session`). Opening a cloud document returns its editor URL; agent writes to it appear live.

`underleaf render --root ./project --target "file:report.underleaf" --watch` re-renders `report.pdf` every time the file changes. Through MCP this is automatic: each successful write to a local file re-renders the PDF beside it, and the write result's `preview` field names it.

## Cloud documents and copies

Local files and cloud documents are separate. Nothing links them: to move a document across, copy it.

```sh
underleaf documents list --profile default --json
underleaf document read --target cloud:default/DOCUMENT_ID --json
underleaf push --root "/path/to/documents" --local-target "file:report.underleaf" --profile default --json
underleaf pull --root "/path/to/documents" --cloud-target cloud:default/DOCUMENT_ID --out "/path/to/documents/report.underleaf" --json
```

`push` creates a new cloud document from a local file and returns its target. Retrying with the same `--operation-id` returns the same document instead of creating a second one. `pull` writes a cloud document to a new local file; pass `--overwrite` to replace an existing file. Both copies embed their images, so neither depends on the other afterwards. Use the returned cloud server version for later cloud mutations. A clean open website document refreshes after a cloud change; unsaved typing uses the existing conflict workflow.

## Import

Start with `import start --root /path/to/documents --source /path/to/input.pdf --create-path /path/to/documents/new.underleaf --json`, then inspect the job's returned review ID using `import read`. Reviews persist across CLI calls and contain source hashes and diagnostics. Commit all or selected review items with `import commit`; selection and operation IDs are validated before creating a document. Supported formats are reported by the runtime rather than inferred from the filename alone. PDF text extraction and packaged English OCR can run locally.

Underleaf has no in-app AI service: the agent that runs the CLI or MCP server does the writing. A network failure can have an unknown outcome: recover the same operation with `operation receipt` before starting another request. MCP also exposes bounded document, import-review, template, artifact-metadata, account, and capabilities resources. Binary asset contents and local artifact paths are omitted.

`underleaf guide [topic]` prints the manual for people (install, agents, open, targets, editing, markdown, layout, assets, render, import, history, cloud, errors); its text lives in `packages/cli/src/guide.ts` and should change together with the website's Help Center (`src/lib/help-content.ts`). Use `underleaf --help` for command groups, one-line summaries and required flags. Add `--json` for automation. Semantic failures produce a nonzero exit code and retain structured diagnostics. Jobs and operation receipts distinguish completed work, conflicts, cancellation, and unknown acknowledgements.

## Deployment and acceptance checks

The server must apply migrations 048 through 051 before enabling these cloud workflows. Configure a private `AGENT_TOKEN_PEPPER` secret of at least 32 characters, generated separately for each environment. Keep it stable: it derives replayable device-exchange and refresh responses. Without it, device authorization fails explicitly rather than issuing insecure credentials. Existing browser sessions continue using their cookie authentication.

For local development, use the configured Wrangler D1 binding and a gitignored `.dev.vars` secret. Production deployment must apply the same additive migrations to its own D1 database and configure the secret through Cloudflare's secret management. Do not put the secret into client environment variables, a release archive, or a project binding.

`node scripts/smoke-cli-artifact.mjs RELEASE_ARCHIVE.tar.gz` verifies the archive's adjacent `.sha256` checksum, extracts it to a temporary directory, validates the release manifest, and installs that extracted artifact into a disposable location. It runs the bundled runtime with system-only PATH and blocked proxy settings, then checks native editing, persistent jobs/import reviews, local exports, and MCP. On success it prints a compact evidence record with archive bytes and installed prefix size (`du -sk` on macOS/Linux; explicitly unmeasured on Windows). The platform CI matrix passes each target's actual archive.

`node scripts/acceptance-codex-cli.mjs RELEASE_ARCHIVE.tar.gz CODEX_EXECUTABLE` performs the same checksum and extracted-manifest verification before running two real Codex Luna max sessions: one using the CLI, one using MCP. It uses the existing Codex sign-in, temporary projects and invocation-only MCP configuration. It independently checks the saved native document, final edit, PDF signature and PNG signature, retains evidence under the printed temporary directory, and removes the temporary release extraction afterward.
