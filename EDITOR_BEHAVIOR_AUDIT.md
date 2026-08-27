# Editor behavior audit and repair plan

Audited 2026-08-27 on branch `plate-native` at `b86dd20`.

Scope: the Plate-native `/new` and `/compose` editor, text and block selection, keyboard input, block creation and reordering, Markdown behavior, fixed/floating toolbars, scrolling, responsive layouts, dialogs/menus/popovers, focus and accessibility, save feedback, outline behavior, and PDF/split mode.

This audit reflects the current implementation after the earlier editor cleanup commits. It distinguishes current defects from issues already fixed.

## Executive verdict

The editor has most of the right Plate plugins, but its layout and interaction layers are fighting Plate. The highest-severity failures are caused by nested scroll owners and viewport-based toolbar composition, not by missing editor packages.

The first repair must make the document workspace the only vertical scroll owner. Today the workspace scrolls, Plate's container scrolls by the toolbar height, and the contenteditable can also become a scroll container because `overflow-x-hidden` computes the other axis to `auto`. This causes four user-visible problems at once:

1. the first block can sit underneath the sticky toolbar;
2. a reverse trackpad gesture is consumed by the inner 41 px scroll before the document moves;
3. the fixed toolbar creates horizontal scrolling at desktop and mobile widths;
4. drag auto-scroll targets `window`, although the app locks window scrolling and scrolls an inner workspace.

Selection, Enter/new-block behavior, quick-add, and drag/drop also failed during the live browser pass. These need a real-browser contract suite before implementation because the existing jsdom tests do not exercise native selection, `beforeinput`, pointer drag, HTML5 drag/drop, or nested scrolling.

## Runtime evidence

Observed in the running `/new` editor using the real browser surface:

- At a 1280 px viewport the editor canvas was 720 px wide, while the toolbar's content was 1182 px wide.
- At a 390 px viewport the editor canvas was 326 px wide, while the toolbar's content was 582 px wide.
- The Plate container had `clientHeight: 571`, `scrollHeight: 612`, and `scrollTop: 41`—exactly the toolbar height.
- With a long document, the outer workspace had `clientHeight: 792`, `scrollHeight: 3966`, while the Plate container still retained its independent 41 px scroll.
- The first block and toolbar occupied overlapping vertical rectangles when the inner container was scrolled.
- Drag-selecting text collapsed to a caret instead of producing a text range; keyboard Shift+Arrow also did not expand the DOM selection in the audited session.
- Pressing Enter and using Quick Add did not produce a second top-level DOM block in the audited session. Enter appeared as an embedded carriage return in the existing text node.
- The Base UI header menu was solid and completed its open animation in 100 ms. The global claim that every popup is still translucent is no longer true, but the popup stack remains inconsistent and sheets still use slower motion plus backdrop blur.

## Behavior contract

The repair should target this product behavior, matching the useful parts of Notion and Plate rather than cloning either product wholesale.

| Area | Required behavior |
|---|---|
| Text editing | Native caret movement, forward/backward pointer selection, Shift+Arrow selection, double-click word selection, IME composition, and no dropped fast input |
| Block creation | Enter splits a text block, Shift+Enter inserts a soft break, Backspace merges at block start, Quick Add creates and focuses a sibling |
| Text vs block selection | Text drag inside content selects text; gutter/escape selects blocks; selection mode is visually obvious and keyboard-operable |
| Reordering | Grip drag works with a visible drop line, auto-scrolls the actual workspace, supports multi-block drag, and has keyboard move alternatives |
| Markdown | Markdown shortcuts transform while typing; the active block can reveal/edit its Markdown inline; complex blocks have an explicit source fallback |
| Toolbars | No document-level horizontal scroll; primary actions fit; lower-priority actions move into More based on editor container width |
| Popups | Solid shadcn surfaces, consistent focus/escape/outside-click behavior, menus 80–100 ms, dialogs/sheets 120–160 ms, reduced-motion support |
| Scrolling | One document scroll owner; immediate direction reversal; no sticky element hiding content; only code/table/media may scroll horizontally |
| Responsive | Editor and PDF remain reachable on mobile; actions never collide or disappear without an alternative |
| Persistence | Saving/saved/error/conflict remain visible; no interaction or mode switch risks unsaved content |

## Findings

Severity: P0 blocks basic editing; P1 breaks a primary workflow; P2 is important usability/accessibility/architecture debt; P3 is polish.

### P0 — core input, selection, and scrolling

#### E-001: The editor has multiple vertical scroll owners

`DocumentEditorPage` scrolls the workspace, `EditorContainer` sets `overflow-y-auto`, and the editable's `overflow-x-hidden` can compute vertical overflow to `auto`. Wheel and momentum events can therefore be consumed by different ancestors.

Impact: delayed reversal, scroll chaining, sticky offset bugs, unpredictable focus scrolling, and broken drag auto-scroll.

Fix: the workspace must be the only normal document scroll container. Make Plate container and editable overflow-visible on the vertical axis. Use `overflow-x-clip`, not `overflow-x-hidden`, for the editable shell. Keep horizontal overflow only inside code, table, diagram, and media nodes.

Acceptance:

- A DOM assertion finds exactly one vertically scrollable ancestor for ordinary paragraph content.
- Alternating trackpad/wheel deltas move the document on every frame with no dead 41 px step.
- Focusing the first and last blocks never changes a hidden inner `scrollTop`.

#### E-002: The sticky toolbar can cover the first block

The toolbar is rendered inside the independently scrolling Plate container. When that container sits at `scrollTop: 41`, the first block and the 41 px sticky toolbar overlap.

Fix: remove inner scrolling and give the document content a real layout offset below the toolbar. Prefer toolbar-in-flow with sticky positioning against the workspace.

#### E-003: The fixed toolbar creates horizontal document scrolling

At desktop width, `lg:` shows extended toolbar groups based on viewport width even though the editor remains capped near 720 px. At mobile width, even the always-visible groups exceed the canvas. The Plate container becomes the horizontal scroller.

Fix: use container queries or measured priority collapse. The primary bar should contain Undo/Redo, block type, Bold, Italic, Link, Highlight, Insert, and More. Font size, alignment, lists, media, line height, and indentation collapse into grouped menus as space shrinks.

Acceptance:

- `scrollWidth === clientWidth` for the workspace, Plate container, toolbar, and editable at 1440, 1024, 768, and 390 px.
- No feature relies on an invisible horizontal scrollbar.

#### E-004: Text selection is not reliable

The user report and browser pass both show selection failures. Pointer drag collapsed to a caret and Shift+Arrow did not expand the selection in the audited session. Toolbar overlap and block-selection/DnD wrappers are likely contributors, but the exact event-level cause must be isolated with native browser traces.

Fix sequence:

1. repair scroll/overlay topology;
2. test a minimal editor without DnD and block selection;
3. re-enable BlockSelection, then DndPlugin, to identify the first interfering layer;
4. compare local wrappers with the matching Plate registry components for the installed version;
5. add selection tests before restoring extra chrome.

#### E-005: Enter and Quick Add do not reliably create top-level blocks

In the live pass, Enter added a carriage return to the existing Slate text node and Quick Add returned focus to the existing block rather than rendering a sibling. Existing route tests only prove that character input changes `textContent`.

Fix: add real-browser tests for Enter, Shift+Enter, Backspace merge, paste with newlines, and Quick Add. Trace `keydown` and `beforeinput` through Plate before changing transforms.

#### E-006: Drag auto-scroll targets the wrong surface

`DndPlugin` enables its scroller without a `containerRef`. Plate therefore scrolls `window`. Underleaf uses `h-screen overflow-hidden`; the real scroller is the workspace div.

Fix: pass the workspace scroll ref through DnD scroller options, or provide an Underleaf edge scroller bound to that element. Verify upward and downward auto-scroll in a long document.

#### E-007: No browser interaction suite protects core editing

The repository has 299 passing Vitest files and 5,188 passing tests, but no Playwright/Cypress browser suite. Plugin-presence and jsdom typing tests cannot catch the failures above.

Fix: add a small, deterministic browser contract suite that boots a seeded V2 document without cloud dependencies.

### P1 — block behavior and Notion-like workflow

#### E-008: Block reordering is not dependable or fully reachable

The HTML5 drag backend, wrong scroll target, nested scrolling, and hover-only gutter combine into a fragile drag experience. There is no browser test for drop order or the drop indicator.

Fix: validate pointer drag on paragraphs, lists, tables, code, columns, and multi-selection. Keep Move Up/Down in the block menu and add `Mod+Shift+Arrow` keyboard movement.

#### E-009: Mobile and touch reordering are unsupported

`react-dnd-html5-backend` is mouse-oriented. Gutter controls are also primarily revealed by hover.

Fix: either add a supported touch backend/sensor strategy or explicitly expose reorder mode and Move Up/Down controls on touch. Do not present a grip that cannot work.

#### E-010: Drag starts and block selection share the same mouse-down path

The grip's `onMouseDown` blurs/collapses the editor and selects blocks before a drag threshold is crossed; click and drag are multiplexed on the same small control.

Fix: preserve the text selection until an actual drag starts, use pointer-distance activation, and open the menu only on a completed click.

#### E-011: Gutter targets are too small

Quick Add and grip are about 22×22 px, below a comfortable touch/pointer target. They are also positioned outside the content column and can clip at narrow widths.

Fix: use at least a 32 px desktop target and 40–44 px touch target with a non-layout-shifting gutter.

#### E-012: Notion's block keyboard model is incomplete

Escape-to-select is inherited from Plate, but the product has no documented and tested contract for arrow navigation, Shift+Arrow range selection, Enter-to-edit, Delete, duplicate, and keyboard movement of selected blocks.

Fix: adopt a clear block-mode contract and expose it in the command palette/help.

#### E-013: Block outline navigation is not a substitute for block selection

The outline is useful for navigation, but selection, reorder, and current-block source must follow the editor's active block and selected block set directly. Do not overload outline state as editor state.

### P1 — active-block Markdown

#### E-014: Current-block Markdown is a modal utility, not an editing mode

`CurrentBlockSourceSheet` is actually a dialog. It is only reachable through the block menu/command palette and removes the user from the document context. This does not meet the requested Notion-like active-block behavior.

Fix: add an inline active-block source mode:

- for text-like blocks, reveal an opaque, auto-sizing Markdown editor in the block on demand (and optionally via a user preference while focused);
- preserve the stable block ID and surrounding selection;
- Escape cancels, `Mod+Enter` applies, blur follows an explicit save/cancel policy;
- complex blocks use a scoped source panel with schema-aware fields where raw Markdown cannot round-trip safely.

#### E-015: “Preview” in the source dialog is only a raw `<pre>`

The Preview tab shows the same Markdown string, not rendered Markdown or the resulting Plate block.

Fix: render the parsed candidate through the static Plate viewer and show parse errors without mutating the document.

#### E-016: Scoped Markdown replacement lacks behavior tests

There is no `current-block-source-sheet.test.tsx`. Whole-document Markdown tests cover a core subset, but not stable-ID preservation, sibling preservation, invalid input, lists, tables, callouts/MDX, math, media, or focus restoration.

#### E-017: Markdown syntax visibility needs a precise product contract

Markdown shortcuts currently transform delimiters into rich marks. The requested behavior should be explicit: editable raw source, visual-only delimiter decorations, or a preference between rich and source editing. The recommended default is rich editing plus a fast inline source toggle; always-visible fake delimiters are confusing if the caret cannot edit them.

### P1 — toolbar, selection chrome, and commands

#### E-018: Toolbar responsiveness uses viewport breakpoints instead of editor width

This is why overflow is worse at a wide desktop viewport: `lg:` reveals controls while the centered canvas remains narrow. Split view has the same problem.

#### E-019: Toolbar semantics are noisy

Each toggle is wrapped in its own Radix toggle group, producing many single-item `radiogroup` elements in the accessibility tree. Independent formatting marks should be toggle buttons with `aria-pressed`, not separate radio groups.

#### E-020: Split-button markup contains nested interactive semantics

Several toolbar split buttons render a `role=button` span inside another toolbar button. This complicates focus, Enter/Space handling, and screen-reader output.

Fix: use two sibling buttons inside a non-interactive group.

#### E-021: Mobile Export has no accessible name

At mobile width the visible label is hidden, and the trigger has no `aria-label`; the accessibility snapshot exposes an unnamed button.

#### E-022: Header controls can collide at intermediate widths

The view switcher is absolutely centered while title and action clusters occupy normal flex layout. Long titles, save state, health, export, and settings can overlap the centered switcher.

Fix: use a three-column grid or collapse the view switcher by available space.

#### E-023: Action definitions are still split

The command palette has a shared registry for some actions, but toolbar, slash menu, header export, and block menu still define labels, shortcuts, enablement, and execution separately.

Fix: extend the registry to a common action descriptor consumed by every surface.

### P1 — popup and motion system

#### E-024: The editor still uses three popup systems

Product chrome uses Base UI, Plate controls use Radix, and the block menu is a hand-built portal. Shapes, focus behavior, trigger APIs, keyboard navigation, z-index, and animation state conventions differ.

Fix: use the existing Base UI shadcn primitives for product surfaces. Keep a thin Plate adapter only where Plate requires Radix integration, with identical tokens and behavior.

#### E-025: Motion timing remains inconsistent

Base menus/dialogs use 100 ms, sheets use 150–200 ms with a 40 px translation, Plate popovers depend on animation utility defaults, and some components use springs or 200–500 ms transitions.

Motion contract:

- menu/tooltip/popover: 80–100 ms, opacity plus at most 2–4 px translation;
- dialog: 120–140 ms;
- sheet: 140–160 ms, 12–16 px translation;
- no blur animation for routine editor surfaces;
- all primitives honor `prefers-reduced-motion`.

#### E-026: Sheet overlays are still translucent and blurred

The sheet backdrop uses `bg-black/10` and `backdrop-blur-xs`; the sheet takes 200 ms and moves 40 px. This is likely part of the “slow popup” report.

Fix: remove backdrop blur, use a simple dim layer, shorten translation and duration.

#### E-027: Base popover has no explicit motion/reduced-motion contract

`ui/popover.tsx` has starting/ending scale states but no explicit transition duration or reduced-motion classes. Plate popovers use a different Radix animation path.

#### E-028: The block menu remains a custom portal

It now implements basic arrow navigation and focus restoration, but it still duplicates menu semantics, outside-click handling, placement, collision logic, and animation.

Fix: rebuild it with the canonical context/dropdown menu primitive anchored to the grip or pointer.

#### E-029: Popup z-index values are uncoordinated

Editor surfaces use values including 50, 100, and 500. A documented overlay scale is needed for toolbar, combobox, menu, modal, toast, and drag preview layers.

### P2 — editing completeness and trust

#### E-030: Focus preservation is not systematically tested

Opening formatting menus, applying marks, opening source, changing view, and closing dialogs must restore the caret/selection. Existing tests mostly assert rendered labels.

#### E-031: Paste behavior has no product-level contract

Plain text, rich HTML, Markdown, multi-paragraph text, tables, images, and files need explicit precedence rules and browser tests.

#### E-032: IME, dead keys, dictation, and composition are untested

These are especially vulnerable while changing active-block source mode or toggling layouts.

#### E-033: Undo/redo boundaries are not defined for structural actions

Block source apply, multi-block move, duplicate, type conversion, AI replacement, and import should each be a predictable single undo unit.

#### E-034: Drag/drop and selection state can become stale across menus

Block menu actions derive selected IDs when the menu renders. Closing, focus restoration, and structural transforms need tests that prove selection is cleared or retained intentionally.

#### E-035: The source modal is misnamed and semantically confusing

`CurrentBlockSourceSheet` renders a Dialog. Name and primitive should match the intended interaction to avoid future styling and focus mistakes.

#### E-036: Plate packages are on mixed 53.x versions

The install mixes `platejs 53.3.7`, DnD `53.3.8`, selection `53.1.6`, floating/basic nodes `53.0.0`, and other patches. Peer ranges permit this, but cross-package behavior is harder to reproduce and registry UI may not match package APIs exactly.

Fix: align the Plate family to one verified compatible release set in a dedicated change, after the browser contract exists.

#### E-037: Legacy editor components still obscure ownership

The repository retains legacy block/sortable/editor toolbar components and tests alongside the Plate-native surface. Engineers can fix or test the wrong editor.

Fix: mark legacy paths clearly, remove unreachable code after migration sign-off, and name V2 tests around the actual route.

#### E-038: Product docs overstate behavior that is not dependable

`FEATURES.md` claims seamless drag/drop and Markdown-flavored editing. Those should remain release-blocking contract items, not marketing-only claims.

## Repair plan

### Phase 0 — lock the browser contract (1–2 days)

1. Add Playwright with a seeded, API-independent V2 document fixture.
2. Add failing tests for selection, Enter, Quick Add, drag/drop, scroll reversal, toolbar overflow, and popup focus.
3. Capture DOM scroll-owner assertions and toolbar geometry at 1440, 1024, 768, and 390 px.
4. Record the keyboard contract for text mode and block mode.

Exit gate: failures reproduce without manual timing and fail for the right reason.

### Phase 1 — fix scroll and layout topology (1–3 days)

1. Make the workspace the sole vertical scroller.
2. Remove vertical overflow from Plate container/editable; replace `overflow-x-hidden` with clipping that does not create another scroll context.
3. Keep the fixed toolbar in normal layout and sticky against the workspace.
4. Bind DnD auto-scroll to the workspace ref.
5. Add scroll padding for outline/block navigation and focused nodes.

Exit gate: no inner scrollTop, no first-block overlap, immediate reversal, drag auto-scroll works.

### Phase 2 — restore native editing and selection (2–4 days)

1. Re-test native input after Phase 1.
2. Bisect BlockSelection and Dnd wrappers if selection/Enter still fail.
3. Restore pointer/keyboard selection, Enter split, soft break, merge, copy/cut/paste, and IME.
4. Define block-mode keyboard navigation.
5. Make each structural edit a clean undo transaction.

Exit gate: the core editor contract passes for paragraphs, headings, lists, code, tables, columns, and callouts.

### Phase 3 — rebuild block drag and gutter behavior (2–4 days)

1. Add activation threshold and delay blur/selection until drag start.
2. Correct drop indicators and long-document auto-scroll.
3. Enlarge gutter targets and make them stable at all zoom levels.
4. Add touch/reorder-mode behavior or remove nonfunctional touch drag affordances.
5. Add keyboard Move Up/Down and multi-block movement.

Exit gate: reorder is reliable by mouse, keyboard, and the chosen touch strategy.

### Phase 4 — active-block Markdown (3–5 days)

1. Add stable active-block tracking.
2. Implement inline source toggle for text-like blocks.
3. Render a true parsed preview for scoped source edits.
4. Preserve block ID, siblings, selection, and undo history.
5. Add schema-aware fallback UI for complex blocks and complete round-trip tests.

Exit gate: Markdown source follows the active block and applies/cancels without collateral changes.

### Phase 5 — responsive toolbar and command model (2–4 days)

1. Replace viewport-only toolbar breakpoints with editor container queries.
2. Define primary actions and grouped More menus for each width.
3. Fix toggle/split-button semantics and all accessible names.
4. Move labels, shortcuts, enablement, and execution into shared action descriptors.
5. Verify header collision behavior and split mode.

Exit gate: no horizontal editor scrolling and every action remains reachable.

### Phase 6 — popup consolidation and motion pass (2–4 days)

1. Inventory each editor overlay by semantic type.
2. Consolidate on Base UI shadcn surfaces with a small Plate adapter.
3. Rebuild the block menu on the canonical primitive.
4. Apply solid surfaces, the motion contract, reduced motion, and a z-index scale.
5. Test focus placement, focus return, Escape, outside click, arrow navigation, and collision handling.

Exit gate: editor overlays feel immediate and behave consistently by mouse and keyboard.

### Phase 7 — hardening and cleanup (2–3 days)

1. Add paste, IME, accessibility, theme, and save/conflict scenarios.
2. Align Plate package versions.
3. Remove or quarantine legacy editor code.
4. Update PRD, FEATURES, shortcuts/help, and release checklist.
5. Run typecheck, tests, build, and the browser contract suite.

## Required browser acceptance suite

1. Type 500 characters quickly; undo and redo restore exact content.
2. Enter creates a sibling; Shift+Enter creates a soft break; Backspace merges at start.
3. Select forward and backward by pointer; Shift+Arrow in both directions; double-click a word.
4. Run Cmd/Ctrl+A through the documented text/block/document sequence.
5. Apply every fixed/floating toolbar mark without losing selection.
6. Paste plain text, multi-paragraph text, HTML, Markdown, table data, image, and file.
7. Open slash commands, filter, navigate, select, and cancel entirely by keyboard.
8. Quick Add creates and focuses a block.
9. Drag one and multiple blocks above/below; auto-scroll a long document; undo the move.
10. Move selected blocks by keyboard and block menu.
11. Toggle active-block Markdown; preview, apply, cancel, and handle invalid syntax.
12. Switch Editor/Split/PDF without losing editor state or causing horizontal scroll.
13. Reverse scroll direction immediately at the top, middle, and bottom of a long document.
14. Open every editor menu/popover/dialog/sheet and verify focus, Escape, outside click, opacity, and reduced motion.
15. Run at 1440, 1024, 768, and 390 px with no clipped or unnamed primary action.
16. Simulate saving, saved, offline/error, and conflict recovery.

## Verification completed for this audit

- `bun run typecheck`: passed.
- `bun run test:run`: 299 files passed, 5,188 tests passed.
- Live browser audit: `/new` at desktop, tablet, and mobile widths.
- Source review: editor kit, page/layout, DnD, block selection, toolbar, active-block source, popup primitives, responsive header, and current tests.
- Reference behavior checked against current official Plate DnD, block-selection, floating-toolbar, slash-command documentation and Notion's official editing/keyboard guidance.

The green suite is a baseline, not evidence that the editor is behaviorally correct; the missing browser contract is itself one of the main audit findings.
