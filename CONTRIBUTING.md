# Contributing

Bug reports and pull requests are welcome. For a larger change, open an issue first so we can agree on the approach.

Set the project up as described in [Build from source](README.md#build-from-source).

## Before you open a pull request

```sh
bun run typecheck
bun run test:run
bun run test:tooling      # module size, import cycles and repository rules
cargo test --workspace
bun run build
```

`test:tooling` expects the engine to be built (`cargo build -p underleaf-mcp`).

To run one test file: `bunx vitest run path/to/file.test.ts`.

The end-to-end tests drive the real desktop app:

```sh
bun run build && cargo build -p underleaf-mcp && bun apps/desktop/build.ts
cd e2e && bunx playwright test
```

On Linux without a display, put `xvfb-run -a -s "-screen 0 1920x1080x24"` in front of `bunx`.

## Conventions

- Import modules directly. There are no barrel files.
- Documents are always stored as V2 Plate JSON. Markdown is only for reading, writing and pasting.
- The Markdown parser lives in `crates/underleaf-markdown` and nowhere else.
- Read [DESIGN.md](DESIGN.md) before changing the interface.
- Add new agent capabilities as actions on the existing MCP tools, and update `crates/underleaf-mcp/assets/tools.json`.

[AGENTS.md](AGENTS.md) and [CLAUDE.md](CLAUDE.md) have the full architecture notes. They are written for coding agents, and they are just as useful to people.
