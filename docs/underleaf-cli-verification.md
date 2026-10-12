# Unified Underleaf implementation and verification

Implementation, integration review and macOS ARM64 installed-artifact acceptance are complete in the main checkout. This record separates passing internal checks from release gates that need an actual production deployment, another operating system, or a user pilot.

## Milestone evidence

| Milestone | Implemented result | Verification boundary |
| --- | --- | --- |
| M0 | Frozen capability matrix, runtime/compiler decision, native reference fixtures | Real native PDF, page PNG, bundled fonts, Chromium diagrams, image codecs and OCR; artifact measurements recorded after packaging |
| M1 | Strict contracts, one native operation vocabulary, application services and typed runtime ports | Atomic operation/conformance tests; invalid batches preserve state; browser compatibility retained |
| M2 | Scoped device grants, rotating credentials, authoritative domain services, receipts and additive migrations | Actual Hono routes with SQLite D1 and R2 test ports; owner/scope checks, rotation/revocation, duplicate claims and lost acknowledgements |
| M3 | Transaction-bound change feed, clean Plate refresh, dirty conflict recovery, unavailable-document handling and PDF invalidation | Real Plate integration and website acceptance; clean CLI edit updates the open PDF; conflict recovery preserves typed content |
| M4 | Digest-guarded local files, owned locks, atomic writes, portable assets and explicit local/cloud links | Actual filesystem, desktop/runtime races and HTTP sync fixtures; separate local digest and cloud revision preconditions |
| M5 | Native editing, publishing, lifecycle, personal/marketplace templates, snapshots and guarded undo | Shared strict schemas and registry; lifecycle/history/asset integration and isolation tests |
| M6 | Shared export serializers, isolated native compiler, diagram/drawing/media adapters, durable jobs and artifacts | Actual compiler/Chromium/PDF.js outputs; all six export formats; explicit format diagnostics and cancellation |
| M7 | Persistent import reviews, selected-item commit, PDF/DOCX/HTML/image codecs, English OCR and existing AI session workflows | Separate-process review/recovery, native/asset binding, real import workers, AI concurrency and retry integration |
| M8 | CLI JSON/help/exit behavior, official-SDK stdio MCP, bounded resources and explicit live adapter | Actual subprocess/SDK tests, bridge protocol tests, installed-artifact smoke and separate real Codex CLI/MCP scenarios |
| M9 | Self-contained runtime/media/font/OCR package, manifests/licenses/checksums, installer update/rollback/uninstall, docs and platform CI | macOS ARM64 is the internal verification target; other platform artifacts, signing, publication and pilot remain release gates |

See [the capability matrix](underleaf-capability-matrix.md) for exact interfaces and local/cloud/live boundaries. An offline local render does not require an account. DOCX follows the existing account policy. Cloud/AI integration uses controlled fixtures here; production credentials and billing are not exercised.

## Reproducible checks

Verified locally on 12 October 2026, macOS ARM64 (8 GB M1): strict frontend,
Electron, API and package typechecks pass. The full suite passes **511 files /
4,429 tests** under the official Node 24.21.0 runtime, using one worker to fit the
8 GB development machine. The dedicated serializer
suite passes **303 tests** with **100% statements, branches, functions and
lines**, including the extracted package implementations. Node tooling tests
pass **41 tests**, with one Windows-only uninstall test skipped on macOS. Test
inventory validation passes all six tiers. Production web, Electron and CLI builds
pass; website bundle budgets pass (shell 165.4 KiB, editor 699.5 KiB, global CSS
49.2 KiB gzip). The full test run took 438.83 seconds.

The full run caught and corrected HTML/DOCX regressions before final packaging.
Browser codecs bind the complete existing static kit; Node binds its isolated
renderers. Original browser HTML regressions, real six-format headless exports,
divider rendering, inline math identity and Word code fonts are covered.

Run strict typechecking first, then the full Vitest suite with at most two workers, then production builds. Serializer changes also require the dedicated pipeline coverage check. The installer smoke exercises the exact package with a system-only PATH, a private state directory, a Unicode/spaces installation prefix and unavailable network proxies.

```sh
bun run typecheck
bun run test:run
bun run test:pipeline:coverage
node scripts/check-test-tiers.mjs
node --test scripts/*.test.mjs
bun run check:architecture
bun run build
bun run build:electron
bun run check:bundle
bun run dist:cli
node scripts/smoke-cli-artifact.mjs
node scripts/acceptance-codex-cli.mjs
```

The actual Codex acceptance harness runs two separate ephemeral Luna max sessions. One uses shell commands; the other uses MCP. The harness independently validates the saved V2 structure, unique node IDs, required content families, final persisted revision text and PDF/PNG signatures. It preserves evidence in a disposable directory and does not change the user's Codex configuration. The local shell scenario uses the explicitly selected full-access sandbox because native Chromium helpers need host execution permission. The MCP scenario keeps `workspace-write` and grants only its disposable Underleaf server the tools authorized by the acceptance prompt. The final harness parses every PDF page and requires the persisted final edit to appear in its extracted text, in addition to checking PDF/PNG signatures.

## Review corrections and website acceptance

Final review corrected first-use job-directory initialization, retry-stable blank creation, named connection profiles versus the server's personal collection, and recovery hashes for lost cloud acknowledgements. CLI help now exposes command-specific flags; malformed native input returns bounded validation details, and an unsupported destination flag cannot be silently ignored. The packaged HTML path uses a typed lazy ESM boundary around React's CommonJS server entry. MCP publishes explicit tool annotations while preserving the agent client's approval policy.

Visual acceptance found a tall SVG diagram clipping at page width. The shared Typst serializer now measures inside the actual layout width and uses the printable content height. A native compiler/PDF.js pixel regression verifies that both ends of a tall SVG survive rendering; the actual Codex PDF's complete vertical diagram and caption were also reviewed.

The website acceptance used the production build, actual Plate editor, Hono routes, SQLite D1 and R2 test ports. It verified clean external edits refreshing an open PDF, dirty concurrent edits preserving typing, remote trash/restore locking and unlocking the editor, and Save a copy retaining the typed text after reload. The unavailable-document notice stays accessible without an overlapping conflict dialog. The recovered copy exported through browser tools to HTML with no diagnostics and rendered correctly in the PDF viewer. Disposable tabs and fixture servers were removed; the user's original tab was retained.

## Installed archive and real Codex evidence

The final macOS ARM64 archive is **372,418,669 bytes (355.2 MiB)**. Its SHA-256 is `e9fd54f9134d509d14d3cb993888d013e4677e7776089729b41bad68381513ed`. The installed prefix occupies **1,156,112 KiB (about 1.10 GiB)**, measured with `du -sk`. This is the complete offline distribution, including its runtime, compiler, fonts, private browser, codecs and OCR; it is not a small bootstrap download.

The exact archive passed the installer smoke with unavailable network proxies and a system-only PATH. The test created and edited a native document, rendered PDF/PNG/Typst/HTML/Markdown, observed jobs from separate CLI processes, reopened an import review, committed one selected native item, and started the official SDK MCP client. DOCX is covered by real service integration and entitlement tests, rather than being represented as an offline anonymous export.

### Installed runtime measurements

The same packaged Node 24.21.0 runtime was measured with a system-only PATH,
unavailable HTTP/HTTPS proxies and private project/config directories. Each
command started a new process. Development servers and test/build processes
were stopped; ordinary desktop apps remained open. The filesystem cache was
not flushed, so these are first-use and repeat-process observations, not
controlled cold-boot benchmarks.

| Operation | Elapsed time | Sampled peak process-tree RSS |
| --- | ---: | ---: |
| Capabilities, first invocation | 2,013 ms | 61.9 MiB |
| Capabilities, next two invocations | 124 / 114 ms | Too short for reliable sampling |
| Create / read / apply | 160 / 131 / 182 ms | Too few samples for reliable peaks |
| PDF, first fresh process | 12,486 ms | 940.5 MiB |
| PDF, second fresh process | 6,434 ms | 1,002.7 MiB |

The PDF fixture contained 124 top-level native elements: a heading, equation,
Mermaid diagram, table and 120 paragraphs. The two exports used separate
operation IDs. The resulting PDF had 12 pages; PDF.js verified the heading and
last paragraph, and the first and last page previews were visually reviewed.
RSS was summed across observed child processes, including the
compiler and Chromium, every 100 ms; this is a sampled maximum, not an exact
kernel high-water mark. Evidence and both resulting PDFs are retained in
`/var/folders/jr/bhppcl7x425f6cxy12dtcwth0000gn/T/underleaf-artifact-measure-3n6zA1`.
These measurements establish the current footprint, rather than guaranteeing
latency on other machines or documents.

Two separate actual Luna max sessions passed on this archive:

| Interface | Saved native elements | Final PDF bytes | First-page PNG bytes |
| --- | ---: | ---: | ---: |
| CLI | 15 | 31,443 | 75,158 |
| MCP | 16 | 29,192 | 53,800 |

Both scenarios validated required node families, unique recursive IDs, final native readback, PDF text containing the final edit, diagnostics and all-page visual review. Native document and output bytes were checked independently of the model's success report. The private evidence directory was `/var/folders/jr/bhppcl7x425f6cxy12dtcwth0000gn/T/underleaf-codex-acceptance-OQ2h14`; it contains the resulting documents, PDFs, page previews and JSONL execution logs.

## Existing architecture failures

The architecture guard currently reports two pre-existing module-size failures: `src/components/ui/block-draggable.tsx` has 593 lines against a 592-line exception, and the user's independently modified `src/components/ui/block-menu.tsx` has 557 lines against the 500-line default. Those files are outside this implementation; the architecture baseline has not been relaxed. The three unrelated working-tree edits remain excluded from the implementation commit.

## Release gates

- Run the actual macOS x64, Linux x64 and Windows x64 artifact jobs before claiming those distributions work.
- Configure the private agent-token pepper and apply migrations 048–051 to the intended production environment before enabling cloud CLI grants there. The pepper is a server secret and is never packaged.
- Complete production device-login/cloud acceptance, public signing/distribution and a user pilot before a public full-parity release.
- Treat renderer parity as tested native semantics and reviewed layout, rather than PDF byte identity or a promise that every external import is lossless.
