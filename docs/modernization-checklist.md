# Modernization checklist

Use this checklist for refactors that change an internal boundary without changing
the editor, API, storage, or desktop user contract.

- [ ] Identify the boundary being modernized and the compatibility behavior that must remain.
- [ ] Replace unsafe test doubles with a typed builder or a narrow adapter at the test boundary.
- [ ] Add or update a focused contract test for lifecycle, security, ordering, or idempotency behavior.
- [ ] Keep migrations and compatibility facades explicit; do not silently broaden an API or persisted schema.
- [ ] Run the smallest relevant verification first, then `bun run typecheck` when the shared types are affected.
- [ ] Record deferred route families or large migrations in the change summary.
- [ ] Remove a compatibility patch only after the upstream version and behavior test prove it is no longer needed.

The RF-113/RF-116/RF-119/RF-120 tooling changes use this checklist. They add
test fixtures, critical coverage projects, and a guarded dependency patch; no
runtime API, persistence, cookie, IPC, or editor output contract is changed.
