# Underleaf Design

Start the site with `bun run dev` and open [/design](http://localhost:5173/design). The playground runs only in development. The inspector edits an in-memory document. Preview a narrow panel, long labels, dark mode, and different platform treatments without changing saved preferences. Use the real desktop app for window chrome, native menus, editor focus, and print checks.

## What belongs where

- The workspace uses the platform font and a neutral desk. The editor title bar fades into the canvas and blurs content as it scrolls underneath. The sidebar is opaque, including behind its title-bar controls. Continuous view follows the workspace theme with a slightly lighter writing surface in light mode and a darker one in dark mode. Pages view and print keep the document’s paper color. Use the chosen accent for focus, selection, the primary action, and Chipi.
- Keep the formatting dock floating 16px from the bottom at every width. It follows the page center and leaves room for zoom. Keep its original translucent material, 10px corners and 28px controls, with the Windows treatment in `native-toolbar`. The selection bar owns marks. The bottom dock owns paragraph actions.
- Document typography, paper colors and spacing come from publishing settings. Mark interactive chrome inside a page with `data-underleaf-ui`. Keep app styles off printable content. Check both light paper in dark mode and dark paper in light mode.
- The website uses larger display type and printed examples. Match the demo's controls to the editor. Chipi can peek over a page or greet the writer in an empty conversation. Keep the face clear of text and controls.

## Foundations

Use `src/index.css` tokens. Let the controls own their state colors, focus treatment, height and radius. Features arrange them and supply behavior.

| Use | Tokens and conventions |
| --- | --- |
| Type | `text-ui` 13px for controls and labels, `text-xs` 12px for supporting text, `text-2xs` 11px for metadata. Use `font-title` for names and document titles. |
| Spacing | 2px inside tracks, 4–8px between related controls, 12–16px panel insets, 20–32px around larger sections. |
| Ink | `text-foreground` for primary content, `text-muted-foreground` for hints. Reserve `text-ink-faint` for nonessential detail. |
| State | `fill-hover`, `fill-pressed`, `fill-selected`, `brand`, `destructive`, `line`, `line-strong`. Use `ui-focus` for a custom keyboard target. |
| Geometry | Controls use `rounded-md` (6px). Keys use `rounded-key` (4px). Floating bars use 10px, grouped surfaces and popovers 12px, dialogs 16px. |
| Icons | Import from `@underleaf/document-export/product-icons` or an existing UI adapter. Standard icons are 16px. Smaller sizes belong to compact controls. |
| Motion | 100–150ms for feedback, 150–200ms for surfaces. Respect reduced motion. Tooltips wait 500ms. |

## Choose a component

Import directly from `src/components/ui`. Editor and application controls use the same implementations. Preserve focus hooks when portalling editor menus. Prefer native menus through `native-ui.ts` where supported.

| Need | Use |
| --- | --- |
| Action | `Button` with `brand` for the primary action, `outline` for a raised neutral action, `secondary` for a filled one, `ghost` for quiet actions. Supply `loading` with text for pending work. |
| Icon action or toggle | `IconButton` with a required accessible name, optional shortcut tooltip and `aria-pressed` for toggles. Use `ToolbarButton` and the toolbar split controls inside the dock. |
| Input | `Input`, `Textarea`, `SearchField`, `Select`. Use `Stepper` for a bounded sequence and `ChartNumberInput` for partially typed numeric values. |
| Choice | `Switch` for an immediate preference, `Checkbox` for inclusion, `Segmented` for mutually exclusive values and `Tabs` for switching panels. Use `Swatch` for color. |
| Panel | `PanelHeader`, `SidebarItem`, `EmptyState` in `panel.tsx`. Use `PanelSection`, `PanelRow` and `PanelField` in `inspector.tsx` for properties, or `SettingGroup` and `SettingRow` for preferences with hints. |
| Overlay | `Popover` for anchored controls, `DropdownMenu` for actions, `Command` for searchable lists, `Dialog` with header and footer for decisions, `Sheet` for narrow inspectors. |
| Feedback | `Spinner` when duration is unknown. Name it, or hide it when the parent conveys progress. Use `Badge`, `Kbd` and Sonner for status, shortcuts and notifications. |

Use `surface-group` to group related properties, `surface-inset` for a raised item, `ui-composer` for draft and chat inputs, `surface-floating` for pickers, `surface-panel` for dialogs and `shadow-page` only for paper. Avoid stacking multiple outlines and shadows.

## Interaction and accessibility

- Desktop follows the system accent by default; the site starts orange. Keep `brand` for decoration. Pair `brand-solid`, `brand-hover` and `brand-pressed` with `brand-ink` for filled actions. Use the same solid color for menu highlights except on Windows, where the highlight is neutral. Verify 4.5:1 contrast for normal text and 3:1 for meaningful non-text indicators. Give recovery instructions and errors at least `text-xs` and readable ink. Faint text is for redundant metadata.
- Use `ui-field` for compact and multiline inputs, `ui-source` for source editors and `ui-inline-field` for short in-document controls. Keep a visible keyboard indicator on the field or its single-purpose container. Most toolbar actions are 28px tall and menu rows at least 24px. Windows uses 32px actions, 30px rows and 8px surfaces. Provider logos and specialized diagrams such as `CellBorderIcon` may use local artwork.
- Reserve word count, zoom and at least 12px at either edge before positioning the dock. Shorten labels first, then wrap groups. Give review navigation its own row on narrow desks. The dock owns styles, lists, alignment, line height, indentation, insert and history. The selection bar owns marks, text size, links and comments. Show Ask Chipi by the selection when one exists and in the dock otherwise. A demo may show fewer commands; keep this split, working actions and keyboard access.
- Use the named `--z-index-*` levels for tools, coach, menu, modal, spotlight and guide. Menus and dialogs share a level so a portalled child can appear above its parent. Constrain floating surfaces to the viewport, scroll long lists, support Escape and restore keyboard focus.
- Keep one ongoing activity indicator per task. Use quiet status text elsewhere. Use `scrollBehavior()` for programmatic navigation. Provide opaque materials for reduced transparency.

## Review a change

1. Exercise hover, pressed, active, disabled, busy, invalid and keyboard focus states where applicable. Check Tab, arrow keys, Escape and focus restoration.
2. Check a 300px inspector, a short landscape viewport and a wide window. Check desk widths just above and below 420, 600 and 960px. Exercise both sidebar sides, long text, all accents, opposite paper and app themes, reduced motion and reduced transparency. Compare the same controls across the launcher, editor and settings.
3. Keep specialized drag, editing and radio behavior local when a primitive would lose it. Add shared control variants in one place. Avoid new copies under `ui/plate`.
4. Run `bun run typecheck`, `bun run test:run`, `bun run build`, `bun run check:architecture` and `bun run check:bundle`. With the desktop shell and engine built, run `cd e2e && bunx playwright test design-system.spec.ts sidebar.spec.ts --workers=1` for real-window checks and inspector screenshots.

The switch and spinner adapt [BoardUI](https://github.com/BoardUI/boardui/tree/8190cb4318307e7c3ed193e2a6bc6c18fcc73517/components/base). Retain [the MIT notice](public/licenses/boardui.txt) when shipping them.
