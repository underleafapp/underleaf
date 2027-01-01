<div align="center">
  <img src="public/underleaf-app-icon-512.png" alt="" width="88" />
  <h1>Underleaf</h1>
  <p>Ask your agent for a report, a paper or a plan.<br />Underleaf turns it into a real document you can print or share.</p>
  <p>
    <a href="https://underleaf.xyz">Website</a> ·
    <a href="https://underleaf.xyz/write">Try it in your browser</a> ·
    <a href="https://github.com/underleafapp/underleaf/releases/latest">Download</a> ·
    <a href="https://underleaf.xyz/help">Help</a>
  </p>
</div>

![A paper open in the Underleaf editor](docs/editor.png)

Underleaf is a document editor for macOS, Windows and Linux. You write in it like any other editor, and your AI agent can work in the same document through MCP. Documents are files on your computer, with their history beside them.

- **Real pages.** Cover pages, numbered headings, equations, citations, cross-references, timelines, signatures, tables, charts, Mermaid diagrams, code and terminal output. The PDF matches the page you see.
- **Your own agent.** Run Claude, Codex, Antigravity or OpenCode in the side panel under your own account, or connect any agent that speaks MCP. Its changes are marked on the page for you to keep or undo.
- **Local files.** Writing needs no account. When a file changes outside the editor, the changes are merged block by block.
- **Share links.** Publish a read-only copy that anyone can open in a browser. This is the only part that asks you to sign in.
- **Exports.** PDF, Word, Markdown, HTML and plain text, or a portable `.uleaf` file with its images.

## Install

macOS and Linux:

```sh
curl -fsSL https://underleaf.xyz/install.sh | sh
```

Windows:

```powershell
powershell -c "irm https://underleaf.xyz/install.ps1 | iex"
```

This installs the desktop app and the `underleaf` command line. The app keeps itself up to date. For the command line alone, use `install-cli.sh` or `install-cli.ps1` instead.

The macOS app isn't notarized. The install script avoids the Gatekeeper warning that a browser download shows.

## Use it from an agent

Add this to your agent as a stdio MCP server, with full paths:

```sh
~/.underleaf/bin/underleaf mcp serve --root <documents folder>
```

Settings > AI in the app has a prompt with the right paths for your computer that you can paste into any agent.

The same program works from a terminal:

```sh
underleaf open paper.underleaf      # edit in any browser, saved to the file
underleaf build paper.md --pdf      # compile to paper.underleaf and paper.pdf
underleaf read paper.underleaf --format markdown
underleaf check paper.underleaf     # find broken references, citations and math
underleaf layout paper.underleaf    # page count and block positions
underleaf layout paper.underleaf --quality    # measured issues, suggestions and reviewPages
underleaf preview paper.underleaf --review    # one PNG of flagged pages, if any
underleaf optimize paper.underleaf --target-pages 4    # measure changes without saving
underleaf optimize paper.underleaf --target-pages 4 --apply    # save a measured improvement
underleaf preview paper.underleaf --pages 1,3,5  # one PNG of selected pages
underleaf export paper.underleaf    # make a PDF
underleaf share paper.underleaf     # publish a read-only link
```

`build` replaces its output. To pipe Markdown in, use `underleaf build - --out paper.underleaf`. It reports diagnostics and a revision for subsequent edits. Both `build` and `check` exit with status 2 for document errors. For working examples, run `underleaf tool underleaf_read '{"action":"reference","topic":"quick"}'`.

## How it's built

The editor is React and [Plate](https://platejs.org), in an Electron window. Files, history, agents and the MCP server are one Rust program that runs beside it. Chromium prints the PDFs from the same layout the editor shows.

| Folder | What's in it |
| --- | --- |
| `src/` | The editor and the website |
| `packages/` | TypeScript shared by the page: the document model, print styles and figures, schemas, and the accounts API |
| `crates/` | The Rust engine, command line and MCP server |
| `apps/desktop/` | The Electron app and its macOS and Windows integrations |
| `worker/` | The Cloudflare Worker behind underleaf.xyz and share links |
| `templates/` | Marketplace templates |
| `e2e/` | Playwright tests that drive the real app |

A document is a JSON file: a tree of Plate blocks, each with a stable ID, plus its page settings. Agents read and write it as Markdown, but it is never stored that way. [AGENTS.md](AGENTS.md) describes the architecture in detail and [DESIGN.md](DESIGN.md) covers the interface.

## Build from source

You need [Bun](https://bun.sh) 1.4.4, Node 22.5 or later, and stable [Rust](https://rustup.rs) with the WebAssembly target.

```sh
rustup target add wasm32-unknown-unknown
bun install
bun run build
cargo build -p underleaf-mcp
bun run app
```

`bun run build:desktop` packages the app, and `bun run dev` serves the website.

See [CONTRIBUTING.md](CONTRIBUTING.md) for the tests and what to check before a pull request.

## Privacy

Documents stay on your computer unless you share them or an agent you run sends them to its provider. The app reports anonymous usage, never document content. Turn it off in Settings > General or with `DO_NOT_TRACK=1`.

## License

[GPL-3.0-or-later](LICENSE). Bundled fonts keep their own licenses, in `public/fonts`.
