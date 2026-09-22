# Bug audit — 2026-09-22

This change set addresses **146 distinct findings**: 26 agent and inline-AI server defects, 25 agent client defects, 26 other runtime/type-boundary defects, 40 editor/export/UI defects, and 29 post-review editor, rendering, and agent defects. A finding is a reproducible behavior, an error disclosure path, or an unsafe TypeScript boundary that allowed invalid runtime data. Each entry names the main fix location; related tests live beside the code.

## Agent and inline-AI server (26)

| ID | Finding | Main fix |
| --- | --- | --- |
| A01 | Agent CORS policy was frozen at module load instead of resolved per request. | functions/api/agent/index.ts |
| A02 | Malformed agent JSON was reported as payload-too-large. | functions/api/agent/index.ts |
| A03 | A resume answer was not bound to its pending question ID. | functions/api/agent/resume-agent-turn.ts |
| A04 | Invalid resume snapshot validator details leaked into SSE output. | functions/api/agent/resume-agent-turn.ts |
| A05 | Resumed initial document state was not validated. | functions/api/agent/worker-hydration.ts |
| A06 | The staged document digest was not checked before recovery. | functions/api/agent/worker-hydration.ts |
| A07 | Missing resume tool context produced an untyped failure. | functions/api/agent/worker-hydration.ts |
| A08 | Corrupt or orphaned tool histories could be sent to model providers. | functions/api/agent/messages.ts |
| A09 | Permanent provider failures consumed fallback candidates. | functions/api/agent/run-agent.ts |
| A10 | API keys were not rotated before switching fallback models. | functions/api/agent/run-agent.ts |
| A11 | OpenAI media references could remain unresolved without rejection. | functions/api/agent/providers/openai.ts |
| A12 | Gemini media references could remain unresolved without rejection. | functions/api/agent/providers/gemini.ts |
| A13 | Repeated anonymous Gemini function calls could execute twice. | functions/api/agent/providers/gemini.ts |
| A14 | Concurrent workers could claim the same steering row. | functions/api/agent/steering.ts |
| A15 | Corrupt queued attachment JSON could abort queue updates. | functions/api/agent/queue.ts |
| A16 | Tool batch, ID, name, question, and option limits were ineffective. | functions/api/agent/tools.ts |
| A17 | Duplicate remove or move IDs were accepted. | functions/api/agent/tool-operations.ts |
| A18 | showChanges silently accepted malformed baseline JSON. | functions/api/agent/tools.ts |
| A19 | Null or wrongly typed inline-AI input could throw a 500 instead of returning a 400. | functions/api/inline-ai.ts |
| A20 | Inline-AI action lookup accepted inherited object properties. | functions/api/inline-ai.ts |
| A21 | Unknown inline-AI contexts silently fell back to text behavior. | functions/api/inline-ai.ts |
| A22 | Structured table/chart output was checked for JSON syntax, not required shape. | functions/api/inline-ai.ts |
| A23 | Structured-output validator details were returned to the browser. | functions/api/inline-ai.ts |
| A24 | Turn recovery exposed stored provider or database errors. | functions/api/sessions/[id]/turns/[turnId].ts |
| A25 | Persisted resume question fields crossed the API contract through casts. | functions/api/sessions/[id]/turns/[turnId].ts |
| A26 | Snapshot acknowledgement writes had no per-IP rate limit. | functions/api/sessions/[id]/turns/[turnId].ts |

## Agent client and queue (25)

| ID | Finding | Main fix |
| --- | --- | --- |
| B01 | Pre-ack HTTP failures displayed backend/provider text. | src/lib/agent-errors.ts |
| B02 | SSE turn-failed transcript and reducer state leaked provider messages. | src/components/agent-controller.ts |
| B03 | Recovery payload errors were copied into the UI unchecked. | src/components/agent-controller.ts |
| B04 | Chat feedback displayed raw reducer errors. | src/features/agent-runtime/agent-chat-view.tsx |
| B05 | Final PDF compilation exposed raw diagnostic text. | src/features/agent-runtime/use-agent-commit.ts |
| B06 | Snapshot integrity failures displayed raw digest details. | src/features/agent-runtime/use-agent-commit.ts |
| B07 | Conflict acknowledgement failures exposed raw response text. | src/features/agent-runtime/use-agent-commit.ts |
| B08 | Dictation fallback displayed browser speech errors. | src/components/chat-input.tsx |
| B09 | Attachment upload exceptions displayed exception messages. | src/features/agent-composer/attachment-queue.ts |
| B10 | File picker/drop input allowed unsupported attachments downstream. | src/features/agent-composer/attachment-queue.ts |
| B11 | Queue list JSON entered state through an unchecked cast. | src/hooks/use-agent-queue.ts |
| B12 | Queue mutation responses were trusted without contract validation. | src/hooks/use-agent-queue.ts |
| B13 | Queue HTTP errors displayed server error bodies. | src/hooks/use-agent-queue.ts |
| B14 | A failed queue delete left an Undo action for an item that might still exist. | src/hooks/use-agent-queue.ts |
| B15 | Steering response state was accepted without schema validation. | src/hooks/use-agent-queue.ts |
| B16 | A controlled session update invalidated a newly created session's first turn. | src/features/agent-runtime/use-agent-runtime.ts |
| B17 | Ordinary rerenders bumped runtime generation and made in-flight turns stale. | src/features/agent-runtime/use-agent-runtime.ts |
| B18 | Save exceptions could leave the document mutation lock held. | src/features/agent-runtime/use-agent-runtime.ts |
| B19 | A turn could start after save under a changed session/context. | src/features/agent-runtime/use-agent-runtime.ts |
| B20 | A queued turn could send the caller's ID instead of the selected submission ID. | src/features/agent-runtime/use-agent-runtime.ts |
| B21 | Cancellation and stale conflict paths could leave mutation locking enabled. | src/features/agent-runtime/use-agent-commit.ts |
| B22 | The server digest was checked after client media migration, rejecting valid snapshots. | src/features/agent-runtime/snapshots.ts |
| B23 | Streamed terminal snapshots could omit cloudVersion despite a required type. | src/features/agent-runtime/snapshots.ts |
| B24 | Untrusted agent document content/variables crossed runtime boundaries through casts. | src/features/agent-runtime/agent-document.ts |
| B25 | Snapshot application used an overly broad document type and untyped editor history. | src/editor/document/apply-agent-snapshot.ts |

## Other runtime and type boundaries (26)

| ID | Finding | Main fix |
| --- | --- | --- |
| C01 | OAuth success could omit an access token and still be accepted. | functions/api/auth/oauth-services.ts |
| C02 | Google identity fields were blindly cast instead of safely normalized. | functions/api/auth/oauth-services.ts |
| C03 | Checkout responses were accepted without provider shape validation. | functions/api/payments/dodo-client.ts |
| C04 | Customer-list responses were accepted without shape validation. | functions/api/payments/dodo-client.ts |
| C05 | Payment portal responses were accepted without shape validation. | functions/api/payments/portal.ts |
| C06 | Webhook JSON lacked lifecycle/data validation. | functions/api/payments/webhook-decoder.ts |
| C07 | Billing event payloads were cast to arbitrary provider types. | functions/api/payments/billing-provider.ts |
| C08 | Malformed encoded draft IDs could throw outside request handlers. | functions/api/drafts/[id].ts |
| C09 | Malformed encoded snapshot paths had the same uncaught decoding failure. | functions/api/drafts/[id]/snapshots/index.ts |
| C10 | Snapshot SQL rows used an unvalidated any result. | functions/api/drafts/[id]/snapshots/index.ts |
| C11 | OCR Gemini responses were cast directly to the expected payload. | functions/api/ocr.ts |
| C12 | OCR provider and budget failures exposed internal details. | functions/api/ocr.ts |
| C13 | OCR transport responses had an unchecked generic shape. | src/lib/ocr-request.ts |
| C14 | OCR blocks crossed into ImportItem[] through a cast. | src/lib/pdf-import/vision.ts |
| C15 | Upload success JSON was cast directly to UploadResult. | src/lib/upload-service.ts |
| C16 | XHR status zero could throw while constructing Response, leaving an upload pending. | src/lib/upload-service.ts |
| C17 | Malformed crop objects could reach the image cropper. | src/lib/pdf-import/vision.ts |
| C18 | Typst compiler exception text entered user-visible compile state. | src/editor/export/typst/compile.ts |
| C19 | Malformed cover-page fields could crash document serialization. | src/editor/export/typst/serialize-document.ts |
| C20 | Marketplace templates admitted malformed Plate trees. | src/lib/marketplace.ts |
| C21 | Desktop auth payloads were blindly cast to the trusted client type. | src/lib/desktop-auth.ts |
| C22 | Usage-history API data was used without runtime validation. | src/hooks/use-usage-history.ts |
| C23 | Electron context-menu event and webContents used any. | electron/window-factory.ts |
| C24 | Markdown/MDX and callout attributes used any and accepted arbitrary values. | src/components/editor/plugins/markdown-kit.tsx |
| C25 | DOCX plugin state and imported nodes used never[]/Value casts. | src/editor/export/docx.ts |
| C26 | AI Markdown transforms inserted nodes through ad hoc any casts. | src/editor/ai/transforms.ts |

## Editor, export, uploads, and other UI (40)

| ID | Finding | Main fix |
| --- | --- | --- |
| D01 | The top-level error boundary displayed raw exception details. | src/components/error-boundary.tsx |
| D02 | The error boundary built malformed cache-bust URLs. | src/components/error-boundary.tsx |
| D03 | Switching previews could leave the previous document's PDF visible. | src/routes/preview.tsx |
| D04 | A failed preview replacement could retain the previous document title. | src/routes/preview.tsx |
| D05 | Preview load/compile failures displayed raw exception or draft details. | src/routes/preview.tsx |
| D06 | Preview download did not handle a failed dynamic import. | src/routes/preview.tsx |
| D07 | Malformed cover-page fields/lines crossed the export form through any. | src/features/exports/export-dialog.tsx |
| D08 | Cover-page line edits could overwrite another update through stale state. | src/features/exports/export-dialog.tsx |
| D09 | A new PDF compile could leave old preview bytes visible or downloadable. | src/features/exports/export-dialog.tsx |
| D10 | PDF preview failures displayed raw compiler exceptions. | src/features/exports/export-dialog.tsx |
| D11 | Source export actions were available while conversion was pending. | src/features/exports/export-dialog.tsx |
| D12 | A failed source conversion produced downloadable failure-placeholder text. | src/features/exports/export-dialog.tsx |
| D13 | A failed/new source conversion could leave old source text copyable. | src/features/exports/export-dialog.tsx |
| D14 | Export failures displayed raw exception text in toasts. | src/features/exports/export-dialog.tsx |
| D15 | An empty PDF byte array was treated as a successful export. | src/editor/export/export-job.ts |
| D16 | Empty source text was treated as a successful export. | src/editor/export/export-job.ts |
| D17 | Document titles could become unsafe export filename stems. | src/editor/export/export-job.ts |
| D18 | An old upload abort could cancel the replacement upload's state. | src/lib/plate/use-upload-file.ts |
| D19 | Old upload progress/completion could overwrite the current upload. | src/lib/plate/use-upload-file.ts |
| D20 | Upload failures displayed raw exception text. | src/lib/plate/use-upload-file.ts |
| D21 | An invalid publishing font ID could be saved through the settings UI. | src/components/document-settings-sheet.tsx |
| D22 | Invalid font sizes could be saved through the settings UI. | src/components/document-settings-sheet.tsx |
| D23 | Invalid line spacing could be saved through the settings UI. | src/components/document-settings-sheet.tsx |
| D24 | Invalid paper size could be saved through the settings UI. | src/components/document-settings-sheet.tsx |
| D25 | Invalid margins could be saved through the settings UI. | src/components/document-settings-sheet.tsx |
| D26 | Invalid accent colors could be saved through the settings UI. | src/components/document-settings-sheet.tsx |
| D27 | Mermaid render failures displayed raw parser exceptions. | src/components/ui/mermaid-node.tsx |
| D28 | A failed Mermaid rerender could retain the previous diagram SVG. | src/components/ui/mermaid-node.tsx |
| D29 | The three-star horizontal-rule shortcut used an incompatible input rule. | src/components/editor/plugins/basic-blocks-kit.tsx |
| D30 | The plus-sign list shortcut used an incompatible input rule. | src/components/editor/plugins/list-kit.tsx |
| D31 | The unchecked-task list shortcut used an incompatible input rule. | src/components/editor/plugins/list-kit.tsx |
| D32 | Account settings displayed raw backend errors. | src/features/settings/account-section.tsx |
| D33 | Billing settings displayed raw backend errors. | src/features/settings/billing-section.tsx |
| D34 | Sign-in failures displayed raw backend errors. | src/components/sign-in-dialog.tsx |
| D35 | Rate-limit UI displayed raw backend errors. | src/components/rate-limit-dialog.tsx |
| D36 | PDF viewer failures displayed raw parser errors. | src/components/pdf-viewer.tsx |
| D37 | PDF import review displayed raw import failures. | src/components/pdf-import-review-dialog.tsx |
| D38 | Document import review displayed raw import failures. | src/components/document-import-review-dialog.tsx |
| D39 | Conflict recovery displayed raw persistence errors. | src/components/document-conflict-dialog.tsx |
| D40 | Snapshot diff displayed raw storage errors. | src/features/document-diff/document-diff.tsx |

## Post-review editor, rendering, and agent stabilization (29)

| ID | Finding | Main fix | Adversarial regression |
| --- | --- | --- | --- |
| E01 | An equivalent first-save 409 left the document loader permanently unresolved. | src/editor/document/use-document-loader.ts | src/editor/document/document-autosave-lifecycle.test.ts |
| E02 | Remounting the same draft could expose a blank editor before its initial value was hydrated. | src/editor/document/use-document-loader.ts | src/editor/document/document-autosave-lifecycle.test.ts |
| E03 | Desktop autosave was disabled whenever the browser-reported network state was offline. | src/editor/document/use-document-persistence.ts | src/editor/document/document-autosave-lifecycle.test.ts |
| E04 | Renaming an open native document with a stale path could create a second file. | src/editor/document/repository.ts | src/editor/document/repository.test.ts |
| E05 | Renaming the last-opened draft after its editor unmounted could remain only in memory. | src/editor/document/document-switch-lifecycle.ts | src/editor/document/repository.test.ts |
| E06 | A native save wrote directly over the sole copy and could leave a truncated document. | electron/commands.ts | electron/commands-files.test.ts |
| E07 | Atomic native-file replacement silently widened restrictive file permissions. | electron/atomic-file.ts | electron/atomic-file.test.ts |
| E08 | Accepting a conflict fork could immediately flush the source revision into the fork. | src/components/document-conflict-dialog.tsx | src/components/document-conflict-dialog.test.tsx |
| E09 | Conflict recovery could fork an old stored local snapshot instead of the current editor value. | src/components/document-conflict-dialog.tsx | src/components/document-conflict-dialog.test.tsx |
| E10 | Custom element insertion always appended instead of inserting after the selected block. | src/components/editor/transforms.ts | src/components/editor/transforms.test.ts |
| E11 | Page-break insertion always appended instead of inserting after the selected block. | src/components/editor/transforms.ts | src/components/editor/transforms.test.ts |
| E12 | Code copy/run concatenated separate code-line nodes without newline separators. | src/components/ui/code-block-content.ts | src/components/ui/code-block-content.test.ts |
| E13 | A malformed non-string code language could crash the code-block toolbar. | src/components/ui/code-block-content.ts | src/components/ui/code-block-content.test.ts |
| E14 | The document codec flattened rich and merged table cells, losing IDs, spans, styles, metadata, and nested blocks. | src/editor/export/document-ir.ts | src/editor/export/document-ir.adversarial.test.ts |
| E15 | The document codec retained only the first blockquote child. | src/editor/export/document-ir.ts | src/editor/export/document-ir.adversarial.test.ts |
| E16 | Imported inline blockquote children produced an invalid Plate hierarchy. | src/editor/export/document-ir.ts | src/editor/export/document-ir.adversarial.test.ts |
| E17 | Soft returns collapsed into spaces in Typst output. | src/editor/export/serialize-text.ts | src/editor/export/pdf-compilation.adversarial.test.ts |
| E18 | Literal leading `-`, `+`, and `=` text could become Typst list items or headings. | src/editor/export/serialize-text.ts | src/editor/export/pdf-compilation.adversarial.test.ts |
| E19 | Clipboard text containing a visible fraction followed by the same TeX fraction was duplicated. | src/lib/templates/markdown.ts | src/lib/templates/markdown.test.ts |
| E20 | Ordinary prose containing `\\boxed{...}` was falsely promoted to display math. | src/lib/templates/markdown.ts | src/lib/templates/markdown.test.ts |
| E21 | Reading an oversized selected node returned an empty result indistinguishable from empty content. | functions/api/agent/tools.ts | functions/api/agent/tools.v2.test.ts |
| E22 | Change review failed to detect a pure reorder when the same node IDs remained present. | functions/api/agent/tools.ts | functions/api/agent/tools.v2.test.ts |
| E23 | An OpenAI `response.failed` event could be returned as a successful partial answer. | functions/api/agent/providers/openai.ts | functions/api/agent/providers/openai.test.ts |
| E24 | An OpenAI stream ending before a terminal event could be returned as a successful partial answer. | functions/api/agent/providers/openai.ts | functions/api/agent/providers/openai.test.ts |
| E25 | An accepted inline-AI proposal could overwrite edits made after the request began. | src/components/inline-ai.tsx | src/components/inline-ai.test.tsx |
| E26 | Keyboard shortcuts from multiple mounted inline-AI reviews could fire together. | src/features/inline-ai/inline-ai-diff-review.tsx | src/components/inline-ai.test.tsx |
| E27 | A newly opened scoped inline-AI review did not acquire focus, so its shortcuts initially failed. | src/features/inline-ai/inline-ai-diff-review.tsx | src/components/inline-ai.test.tsx |
| E28 | Packaged desktop agent, session, and inline-AI requests omitted the cookie-bearing credential mode. | src/lib/api-url.ts | src/lib/api-url.test.ts, src/editor/ai/transforms.test.ts |
| E29 | Desktop CORS preflight rejected the custom API headers used by authenticated requests. | functions/api/lib/response.ts | functions/api/lib/cors.test.ts |

## Verification

Run the repository gates in order: typecheck, full Vitest run, then production build. The Markdown/Typst pipeline, architecture check, and bundle check are additional gates for this change set. Regression tests were added at the affected boundaries; existing tests were updated when their expected raw error text became safe user-facing copy.
