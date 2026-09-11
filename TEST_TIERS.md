# Test tiers

The repository keeps one Vitest project per verification tier. The tier
manifest is checked before Vitest starts so every test under `src/`,
`functions/`, and `electron/` is assigned exactly once.

| Tier | Selection rule | Command |
|---|---|---|
| `unit` | General `*.test.ts[x]` files under `src/` and `functions/` (run as browser and Worker-compatible projects) | `bun run test:unit` |
| `contract` | Route/schema contracts and future `*.contract.test.ts[x]` files | `bun run test:contract` |
| `adversarial` | `*.adversarial.test.ts[x]` and `*.fragile.test.ts[x]` | `bun run test:adversarial` |
| `pipeline` | Markdown → Typst/PDF serialization contract suite | `bun run test:pipeline:tier` |
| `electron` | All `electron/**/*.test.ts[x]` files | `bun run test:electron` |
| `integration` | `*-integration.test.ts[x]` and `integration/` suites | `bun run test:integration` |

Run `bun run test:tiers` for the complete, low-parallelism tiered suite. The
Vitest project name is printed for every test, which makes CI output explicit.
`bun run test:run` remains the compatibility command for the existing default
Vitest configuration.

## Adding a test

Use the filename suffix that matches the contract being tested. If a test is
intentionally cross-subsystem, place it under an `integration/` directory or
use the `-integration.test` suffix. Add new pipeline files to both the
pipeline config and the manifest; the inventory check will fail until the
selection is explicit.
