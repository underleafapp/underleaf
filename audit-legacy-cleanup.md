# Legacy cleanup audit

## Removed

1. **Duplicate `/compose` editor route** — `src/routes/compose.tsx` was an unreferenced second entry point to `DocumentEditorPage`. Production navigation, desktop deep links, and public links all use `/new`; retaining the duplicate produced a second route, route test, Typst-warmup path, and route-tree branch with fewer supported search parameters. Removed it and regenerated the route tree.
2. **Unmounted `AccountSettings` implementation** — `src/components/account-settings.tsx` and its isolated tests had no imports outside their own test. The active `/settings` route owns account, billing, sign-out, and deletion UI. Removed the duplicate dead component to prevent its billing/delete behavior from drifting from the route.

## Deliberately retained

- The Cloudflare `LegacyContext` adapter remains active infrastructure for mounted endpoint modules; it is not persisted-document compatibility code.
- V2 document validation deliberately identifies older persisted payloads as `legacy-format` solely to reject them with a clear error. It does not read, migrate, or save those formats.
- Local unscoped folder/sidebar state is only read for anonymous sessions, preventing cross-account leakage while preserving offline anonymous state.
