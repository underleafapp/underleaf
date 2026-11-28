# Design system

The product's own interface (editor chrome, home, dialogs, settings). Document
looks are a separate system: themes in `packages/document-core/src/theme.ts`
style the page, and nothing here reaches into the page.

Tokens live in `src/index.css`. In development, `/design` renders every token
and shared component.

## Principles

1. **The page is the hero.** Everything around it is quieter than it: neutral
   ink on white, hairlines instead of outlines, no decoration.
2. **One accent, used like a proofreader's pen.** `brand` marks the caret,
   text selection, focus rings, the selected item and the main call to action
   on a screen. Nothing else is colored. A document's own colors come from its
   theme.
3. **Serif for names, sans for controls.** `font-title` (Source Serif 4,
   regular weight) is for document names and page, section and dialog titles
   at 16px and up. Controls, menus and body text use the sans.
4. **Few values, used everywhere.** One hover, one pressed, one selected state;
   seven type sizes; four radii; four elevations.

## Tokens

| Group | Tokens | Use |
|---|---|---|
| Surfaces | `desk`, `background`, `card`, `popover` | `desk` behind pages and panels; `background` for insets and cards; `popover` for anything floating |
| Ink | `foreground`, `muted-foreground`, `ink-faint` | Text, secondary text, meta text and icons at rest |
| Lines | `line`, `line-strong` (`border` and `input` map to them) | Hairlines; edges of floating surfaces and inputs. Ink at low alpha, so they read on any surface |
| States | `fill-hover`, `fill-pressed`, `fill-selected` | Hover; pressed, open or current; a selected row (brand at 12%) |
| Accent | `brand` (`ring` maps to it) | See principle 2 |

`accent` and `secondary` are shadcn names kept for compatibility: `accent` is a
hover fill and `secondary` is the recessed track of inputs and segmented
controls. Neither is a brand color.

## Type

| Class | Size | Use |
|---|---|---|
| `text-2xs` | 11 | Meta, menu group labels, shortcut hints, kbd |
| `text-xs` | 12 | Secondary labels, small controls |
| `text-ui` | 13 | **Default** for menus, rows, buttons and inputs |
| `text-sm` | 14 | Body text in dialogs and lists |
| `text-base` | 16 | Card titles (serif) |
| `text-lg` | 18 | Section and dialog titles (serif) |
| `text-xl` | 20 | Page titles (serif) |

Letter-spacing tightens with size and is part of each token. Weights are 400,
500 and 600. No arbitrary sizes (`text-[13px]`) in app code.

## Size, radius, elevation

- Controls are 24, 28 or 32px tall. Menu rows are 28px (`menu-row`).
- Radius: 6px controls and rows (`rounded-md`), 10px cards (`rounded-lg`),
  12px floating menus and the editing toolbar, 16px panels and dialogs.
- One shape for every control. Buttons (including `brand`), fields, tabs,
  segmented controls, chips and badges are all rounded rectangles; nothing
  clickable is a pill. Round is only for things that are round by nature:
  switches, color swatches, avatars, slider thumbs and dots.
- Floating surfaces use `surface-floating` (menus, popovers, the command
  palette, select lists); panels and dialogs use `surface-panel`. Both draw a
  hairline edge with a shadow from the elevation scale; neither has a border.
- `shadow-*` utilities read the layered `--elevation-*` tokens. `shadow-page`
  is for paper on the desk.

## Components

Shared components live in `src/components/ui/`: `Button` (`brand` is the
accent button, used once per screen for the main action), `Input`, `Select`, `Segmented`,
`Switch`, `Kbd`, `DropdownMenu`, `Popover`, `Dialog`, `Sheet`, `Command` and
the tooltip. Icons are Phosphor at regular weight, 16px (14px in small
controls).

## Guard

`bun run check:architecture` rejects new raw palette colors
(`bg-neutral-200`, `text-blue-500`), arbitrary font sizes and pill-shaped
controls (`rounded-full` on a button, field, trigger or link) in app UI. Existing
uses are counted per file in `scripts/architecture-baseline.json`; a file may
lose them but not gain more. Marketing pages, vendored kits and the miniature
page thumbnails (`src/components/page-preview.tsx`) are exempt.
