# Underleaf

A local-first document editor shipped as a desktop app (Tauri 2). The page is a Plate editor in React (`src/`, `packages/`); everything else is Rust (`crates/*`, `apps/tauri`).

Verify with `bun run typecheck`, the tests you touched (`bunx vitest run <file>`), `bun run test:tooling`, and `cargo test -p <crate>` for Rust.
