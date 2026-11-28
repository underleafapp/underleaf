# Runtime and dependency boundaries

The application is organized from stable data contracts toward runtime
adapters and user interfaces:

```text
src/contracts  ->  domain/editor services  ->  runtime adapters  ->  UI/routes
```

`src/contracts/` contains runtime-neutral Zod schemas, derived types, pure
policy values, and domain error codes. It must not import browser UI, React,
editor implementation modules, Worker handlers, Electron, or legacy contract
surfaces under `src/types/`.

Worker and Electron modules may consume shared contracts, but contracts must
never depend on those runtimes. Transport-specific response mapping belongs at
the route/adapter edge. The existing architecture checker enforces these
directional rules and rejects newly introduced forbidden import edges:

```sh
bun run check:architecture
```

The checked-in baseline may retain reviewed legacy edges while migrations are
in progress; new reverse edges fail the check and must be migrated or
explicitly reviewed before updating the baseline.
