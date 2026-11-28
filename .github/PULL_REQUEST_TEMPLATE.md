## Modernization checklist

- [ ] The changed boundary and preserved compatibility behavior are documented.
- [ ] Common test doubles use typed builders or narrow adapters instead of broad casts.
- [ ] Focused lifecycle/security/ordering/idempotency tests cover the change.
- [ ] No persisted schema, route, cookie, IPC, or rendered-output contract changed unintentionally.
- [ ] Verification was run for the affected tier; deferred large migrations are listed below.
- [ ] Compatibility patches include a version/checksum/behavior guard and a removal condition.

### Deferred work

<!-- List intentionally deferred route families or large migrations, or write “None”. -->
