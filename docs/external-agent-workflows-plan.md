# Full external-agent workflows

## Outcome

Codex and other assistants can find, create, open, edit, save, duplicate, and export Underleaf documents. Browser tools register automatically. A local MCP companion connects assistants to the same live page in browsers such as Helium, without a permanent panel or permission switches. Normal account access, native document validation, save conflicts, and editor history remain authoritative.

## Implementation steps

1. Add a shared runtime registry. Application tools remain available across routes; document tools bind only to the currently loaded editor. Cleanup must not revoke a newer owner.
2. Add bounded library search, native V2 creation with retry identity, saved document navigation, duplication, explicit save, and capability guidance. Do not expose account administration, payment actions, permanent deletion, or arbitrary execution.
3. Export the captured live revision through existing PDF, native JSON, Markdown, HTML, Typst, and Word adapters. Check Word entitlement. Return filename, MIME type, byte count, and bounded file bytes; reject stale results. A browser download can be initiated separately, but cannot be reported as confirmed on disk.
4. Add a standard stdio MCP companion with a loopback relay. Check the exact Host and browser Origin, bound message sizes/pending calls, forward cancellation, and fail clearly if several tabs make the target ambiguous. The relay must never evaluate scripts or bypass the app's session.
5. Connect the live page automatically to a running companion. Retry quietly when absent; cancel pending work on disconnect and unmount. Compatible browsers also expose the same application tools through WebMCP.
6. Review agents' work for identity races, partial saves, reconnect behavior, oversized payloads, exports, and session boundaries. Write tests for actual behaviors, then typecheck, run relevant tests, and build. Run bundle and test inventory checks; preserve existing unrelated failures and local edits.
7. Exercise the real local page through browser tools and the MCP transport. Document setup, tested coverage, and remaining format/platform limitations. Commit only this task's changes in the main checkout.

## UX and reliability contracts

- There is no floating status panel or opt-in checklist. Existing editor content, save status, undo, exports, and command palette remain the user-facing surfaces.
- Agents read the latest identity/revision before editing or exporting. An applied edit and a successful save are separate results.
- Opening another document must flush the old persistence owner and verify the requested editor has loaded.
- Native Plate content supports all schema families; capability guidance includes examples and restrictions. Import conversion remains subject to the existing import pipeline and review behavior.
- The direct companion requires one-time configuration in the agent host. A browser alone cannot install an MCP server into Codex or another assistant.
- Local HTTP development is the first verified direct connection. Secure hosted pages need a transport permitted by the browser's mixed-content and local-network rules; configuring a trusted Origin does not bypass those rules.

## Verification record

Implementation used GPT-6 Luna agents at maximum reasoning effort for application
workflows, the direct companion, and independent review. Parent review corrected
save acknowledgements followed by navigation failures, creation retry timestamps,
desktop UUID/file-path aliases, account changes during extraction, cancellation
before duplication, tab selection, stale tab metadata, and usable export artifacts.

Final TypeScript checks passed for the renderer, Electron, and Functions. All 97
focused native/editor/application/file/transport/persistence tests across 14 files
passed, as did 12 Node relay/MCP tests. The full suite passed 4,131 tests across 458
files with four existing failures in `src/routes/new.test.tsx` (default panel) and
`src/components/ui/chart-preview.test.tsx` (three old UI expectations). The final
focused run covers the last account-switch, navigation metadata, and cancellation
corrections, plus ordinary-browser read/edit without WebMCP. The test inventory
classifies all 460 files.

The production build passed. Bundle budgets passed at 164.1 KiB gzip for the shell,
691.7 KiB for the editor static closure (701.0 KiB budget), and 49.2 KiB global CSS.

The architecture report has zero import cycles. Its existing size failures remain
in `document-editor-page`, `block-draggable`, and the user's locally modified
`block-menu`. New production modules stay within the 500-line guard; no architecture
or bundle baseline was changed. The user's three unrelated PDF/layout/menu edits
were preserved byte-for-byte.

Real browser WebMCP created, saved, and opened a native document with automatic
access. A real SDK stdio MCP client selected that page, read and edited the live
document, verified saving, and exported a 14,584-byte PDF. PDF text extraction
confirmed the added paragraph in the generated file. The same connection searched
the library, duplicated/opened the document, returned to it, previewed/read/committed
that PDF through the existing import pipeline, and returned to the source. The
visible editor was checked and captured without a floating agent panel.

This verifies local HTTP development with the existing local API. Hosted TLS,
Electron transport connectivity, paid Word export, image upload against a deployed
account, and every node family's rendered layout were not exercised by the smoke.
Their existing adapters, validations, quotas, and conversion limits remain in use.
Secure deployment still needs the trusted loopback TLS setup in
[agent-bridge.md](../scripts/agent-bridge.md).
