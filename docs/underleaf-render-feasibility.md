# Headless render feasibility record

Status: native compilation, cancellation, six-format export integration, durable import reviews and macOS ARM64 installed-artifact acceptance pass with the official packaged Node runtime. The shared serializer passes 303 tests with 100% statements, branches, functions and lines. Real Luna max Codex CLI and MCP sessions produced reviewed PDFs, preserved native edits and verified final PDF text; [the verification record](underleaf-cli-verification.md) records the archive, measurements and remaining public release gates.

## Compiler choice

The browser compiler and the Node compiler are both pinned to `@myriaddreamin/typst-ts-*` 0.7.0. The native package is a Rust/N-API binding with prebuilt platform packages, so the Node renderer can use the same Typst engine generation as the website rather than switching to a separately versioned compiler. The upstream v0.7.0 binding exposes compile and PDF operations, while the renderer derives page PNGs from those exact PDF bytes through PDF.js and `@napi-rs/canvas`.

The official Typst CLI is a viable alternative: it has prebuilt platform binaries and directly supports PDF and page PNG output with page and PPI selection. It would, however, introduce a separately versioned compiler and another native executable to package. The existing binding is the better parity choice for this implementation. Each compile runs in a disposable Node subprocess with a timeout and abort termination. A subprocess is necessary because terminating a JavaScript worker alone does not promptly stop an active native compiler call.

## Fonts and inputs

The renderer passes the shipped Underleaf font catalog explicitly. In the pinned Node binding's `create_universe`, font search starts with the supplied `fontArgs`, scans only those supplied paths, and then adds Typst's embedded fonts. The implementation does not supply host font directories. Underleaf serialization emits no Typst imports or includes, and captured images are mapped as byte-backed shadow files, so the render path does not need to fetch user assets or Typst packages from the network.

The adapter hashes the shipped font catalog into artifact provenance. The compiler receives one immutable V2 capture, its revision, the exact asset manifest, and the captured publishing settings. Compiler output is validated before it is returned as a render artifact.

## Browser-dependent formats

Mermaid uses a private Playwright Chromium context with network requests blocked; its pinned browser bundle is loaded from the installed package. The renderer passes an ID from Node into the page, so it does not depend on secure-origin browser APIs. Drawing SVGs use the extracted document-export serializer, with native canvas rasterization for eraser strokes. PDF page PNGs use PDF.js and the pinned native canvas package. None of these paths opens the editor or requires a user browser.

HTML and DOCX share the codec, IR normalization, variables and native metadata boundaries. Each runtime supplies its static Plate kit: the browser retains its complete UI kit, while Node supplies DOM-independent components and byte-backed generated media. This preserves existing browser export behavior without importing UI code into headless workers. Math, tables, highlighted code, lists, diagrams, drawings, captions, and layout elements have explicit format handling and diagnostics. DOCX loading is lazy so importing the Node render service does not load the DOCX library into unrelated render operations. The distribution bundler resolves the library's extensionless internal ESM specifiers; the packaged runtime smoke test exercises this path.

## Verification

The focused integration fixture covers a real V2 document containing a table, math, drawing, and image bytes. It exercises Markdown, HTML, DOCX with packaged media, Typst source with packaged media, PDF, and page PNG. A separate fixture renders Mermaid through isolated Chromium and compiles the result. Import integration fixtures persist reviews across service instances and cover pagination, source and destination binding, principal binding, selected items, PDF/DOCX worker input validation, and asset byte integrity.

The renderer's `creationTimestamp` option uses Unix seconds, matching the native binding's documented API. The returned artifact digest is lowercase raw SHA-256 hex, matching the shared artifact handle schema.

The complete macOS ARM64 archive is 355.2 MiB and installs to about 1.10 GiB.
A 124-element native fixture, including a Mermaid diagram and 120 paragraphs,
rendered in 12.486 seconds on first invocation and 6.434 seconds on the next
fresh process. Sampled process-tree peak RSS was 940.5 and 1,002.7 MiB. These
observations include compiler/browser descendants, retain the operating
system's filesystem cache and are specific to the 8 GB M1 development machine;
they are not universal latency or memory bounds. See the verification record
for the sampling method and retained evidence.

## Upstream references

- [Typst CLI installation and compilation](https://github.com/typst/typst#installation)
- [Typst PDF export](https://typst.app/docs/reference/pdf/)
- [Typst page PNG export, PPI, and page selection](https://typst.app/docs/reference/png/)
- [typst.ts Node binding v0.7.0 compiler setup](https://raw.githubusercontent.com/Myriad-Dreamin/typst.ts/v0.7.0/packages/typst.node/src/compiler/mod.rs)
- [typst.ts Node binding v0.7.0 API](https://raw.githubusercontent.com/Myriad-Dreamin/typst.ts/v0.7.0/packages/typst.node/src/lib.rs)
