# Styles, redesigned

Status: built (2026-11-29). Differences from the first proposal are noted inline; export/import of style files is in, the paper-size and warm-grey ideas were dropped.

> **Revised 2026-11-29.** The first build exposed every token in five groups and folded page layout into styles. That was too much. Now a style is the look only (typeface pairing, size, line spacing, color, plus a character that isn't adjusted piece by piece), page layout belongs to the document, and the Style tab has four style controls and a Page section. Conference, Thesis and Manuscript are retired as styles (they were page layouts). The sections below describe the first build; AGENTS.md has the current model.

## What is wrong today

I rendered the same one-page report in all eight styles. What they show:

1. **The styles are mostly paint jobs.** Classic and Modern differ by a font the panel then refuses to change (picking a style pins your current fonts, see `applyStyle` in `style-tab.tsx`). So in the panel, a style really comes down to paper color, accent, and a heading decoration. The tile (`Aa` on a colored square with an accent dot) says the same thing: "this is a color".
2. **Dark pages don't belong in a print-first product.** Midnight (navy, sky-blue accent) and Nocturne (charcoal, amber) produce PDFs that print as solid black, lose their look on paper, and match nothing a journal, school or client asks for. They look like an IDE theme, not a document. Technical's blue-grey "mist" paper has the same problem in a milder form: it prints as a grey wash.
3. **Three overlapping ideas, in two places.**
   - *Style* (Style tab): `publishing.theme` + `publishing.style` tokens. Colors, fonts, decoration.
   - *Template* (Page tab, Article / Conference / Thesis): columns, size, margins, leading, justification, numbering, chapter breaks.
   - *Personal templates* (CLI/MCP only, `~/.config/underleaf/templates`): whole documents with content, which the app has no UI for.

   "Conference" vs "Scholarly" is one decision to the person ("how should this paper look?") but is split across two tabs. Font size and line spacing sit in the Style tab, yet the *template* owns them.
4. **Nothing you make can be kept.** You can tune a document perfectly, then you're back to configuring every new one by hand. The primitives exist (`STYLE_TOKENS_SCHEMA` is a good design-token set), but people can only reach half of them, and they can't name or reuse the result.

## The model: one thing, called a Style

> **A style is a named, saved set of design decisions for a document: type, color, page and structure. A document is its content plus a style (and any changes made to it).**

- Styles and page templates merge. "Conference", "Thesis" and "Scholarly" become three styles of the same kind. There is no separate template picker.
- Built-in styles and your own styles are the same object. Built-ins are read-only; you get your own by changing one and saving.
- Documents with content (today's personal templates) stay a separate, later feature: **starter documents**. A starter carries a style, but a style never carries content. Mixing the two makes "apply style" destructive and confusing.

### What a style holds and what it doesn't

The rule: **a style decides how things look; the document decides what they say.**

| In the style (saved, shared) | Stays with the document |
|---|---|
| Body, heading and code fonts; size; line spacing; justification; paragraph separation (space vs first-line indent) | Title, authors, abstract (title block) |
| Heading scale, weight, color, decoration, numbering | Header text, footer text |
| Paper color, accent | Watermark text |
| Margins, columns | Cover page content, paper size (it follows the printer, not the look) |
| Page numbers on/off, running header on/off, footer on/off, chapters on new page | Variables, bibliography |
| Table style, corners, equation numbering, spacing rhythm | Per-block overrides |

### Primitives (the full set people can edit)

Same philosophy as today: every value is a curated choice (an enum, a catalog font, a contrast-checked color). No raw CSS. Any combination still looks finished, and agents can't make a mess.

- **Text**: body font, size (9–14 pt), line spacing (4 steps), justify, *paragraphs: spaced / indented* (new; first-line indent is the norm in humanities and books).
- **Headings**: heading font, scale (compact / standard / expressive), weight, color (ink / accent), decoration (plain / rule / bar), *case: normal / small caps* (new), numbering.
- **Color**: paper (**white, ivory** – light only), accent (any hex that passes the 3:1 contrast check, with a custom picker, not only the 12 swatches).
- **Page**: margins, columns, page numbers, running header (+ section name), footer, chapters start a new page.
- **Elements**: code font, table style, corners, spacing rhythm (tight / normal / airy), equation numbering.

Dark surfaces go away. Existing documents that use `midnight` / `nocturne` keep rendering exactly as they do now through a hidden legacy alias. We never change a file's look when it is opened. They just aren't offered in the gallery any more.

### Built-in styles (new set)

Each built-in is a different *kind of document*, told apart by typography and layout, not by tint:

| Style | For | Key choices |
|---|---|---|
| **Classic** | LaTeX-like article, the default | Latin Modern, 11 pt, one column, plain headings |
| **Conference** | Two-column papers | Latin Modern 10 pt, two columns, narrow margins, justified, 1.1 numbering |
| **Thesis** | Theses, long reports | Source Serif 12 pt, wide margins, relaxed leading, numbered, chapters on new page |
| **Manuscript** | Submissions, drafts for review | 12 pt, double spaced, indented paragraphs, page numbers, no decoration |
| **Humanities** | Essays, history, literature | EB Garamond, indented paragraphs, small-caps regular-weight headings, oxblood accent |
| **Report** | Business and technical reports | Source Serif body, Inter headings, 1.1 numbering, rule under h1, lined tables |
| **Memo** | Proposals, notes, product docs | Inter, compact scale, spaced paragraphs, striped tables, soft corners |
| **Spec** | Specs, runbooks, API docs | IBM Plex Sans + Plex Mono, 1.1.1 numbering, grid tables, white paper |
| **Editorial** | Long-form writing, newsletters | Source Serif body, Playfair headings, ivory paper, airy, rule headings |

These replace Classic/Modern/Editorial/Minimal/Technical/Scholarly/Midnight/Nocturne and Article/Conference/Thesis. Old ids map to their nearest new style (`scholarly` → Humanities, `technical` → Spec, `modern` → Memo, `minimal` → Memo, `article` → Classic) for agents. Old files keep their stored values, so nothing visibly changes in them.

## UI and UX

### Panel structure

The side panel's **Style** and **Page** tabs become one **Style** tab (built; the gallery ended up a two-column flyout beside the panel so the page stays visible during hover preview) (Agent · Insert · Format · **Style** · Info). Top to bottom:

```
┌ Style ──────────────────────────────┐
│ ┌────┐  Humanities          ⋯       │  ← current style card
│ │page│  Modified · 3 changes        │
│ └────┘  [Browse styles]             │
│         Save as style · Revert      │  ← only while modified
├─────────────────────────────────────┤
│ ▸ Text                          •   │  ← dot = differs from style
│ ▸ Headings                          │
│ ▸ Color                             │
│ ▸ Page                          •   │
│ ▸ Elements                          │
├─────────────────────────────────────┤
│ THIS DOCUMENT                       │  ← never saved into a style
│   Title & authors              ›    │
│   Header text / Footer text         │
│   Watermark                         │
│   Cover page                   ›    │
└─────────────────────────────────────┘
```

- **The current style card** is the anchor: a real mini page thumbnail (see below), the style's name, and its state. The state is *one of three*: clean ("Humanities"), modified ("Modified · 3 changes"), or detached ("Lab house style · not on this computer" when the file came from someone else).
- **Customize groups** sit below, collapsed by default except the last one you opened. Each control changed from the style gets a small dot. Hovering it shows the style's value, and clicking the dot resets that one control. The group header carries the dot too, so you can find changes at a glance. This is the "local override" model people know from Figma and Word, without the jargon.
- **"This document"** is a separate, labelled section, so the boundary between "saved in the style" and "belongs to this file" is visible rather than explained.

### Browsing and applying styles

"Browse styles" opens a **gallery flyout** over the desk, to the left of the panel. It's wider than the panel, so thumbnails are big enough to read type:

- Two sections: **Built-in** and **Your styles**, then a final **+ New style from this document** tile.
- **Thumbnails are real pages.** Each one renders a fixed sample (title block, h1, paragraph, h2, table, two columns where the style has them) with the actual print CSS (`buildPrintCssParts`), scaled down. You can see Conference is two columns and Manuscript is double-spaced. A color dot can't show that. The thumbnails are rendered once per style and cached.
- **Hover previews on the real document.** Hovering a tile restyles the page behind the flyout live. Leaving reverts it. Clicking applies it. That's the payoff of having a WYSIWYG page: you choose by looking at *your* document, not a sample. The preview is a transient layer in the document store, never written to the file or history.
- **Applying is one undoable step** and replaces every value the style defines. It never touches "This document" fields. If the document is modified, the click asks once: "Replace your 3 changes with Memo?" with a *Save them as a style first* option, so nobody loses a tuned setup.
- The current style has a check mark. If it's modified, the tile also says so.

### Saving and managing styles

- **Save as style…** (from the card, or the gallery's last tile) opens a small dialog: name (prefilled "Humanities copy"), optional one-line description, and **Use for new documents** checkbox. The document is then "clean" on the new style.
- When the current style is yours, the card offers **Update "Lab house style"** next to Save as new. Updating changes the saved style only. Other documents that use it keep their look until you open them, where the card says "Lab house style was updated · Apply update". Files never restyle silently. This matters because documents are plain files and may be printed or submitted already.
- Each of your tiles has a ⋯ menu: Rename, Duplicate, Use for new documents, Export…, Delete. Built-ins have Duplicate and Use for new documents.
- **Export / import** a style as a small `.underleaf-style` JSON file. Without accounts, that's how a lab or a team shares a house style: put it in the repo, email it, drop it on the gallery to import it.
- **Home screen**: "New document" uses your default style. Its caret menu lists styles ("New Conference paper", "New Memo"...). That is where the old "template" choice lives now: at creation, where people expect it.

### Small things that matter

- The style name is visible in the header's document menu too ("Style: Humanities (modified)"), so the state is never hidden behind a closed panel.
- Command palette: "Change style…", "Save style as…", "Revert to style".
- Typing a size/leading change that matches the style again clears its dot automatically. "Modified" is computed, not a sticky flag.
- Font menu keeps the category groups. Heading-only display faces (Playfair) are only offered for headings.
- Accent picker: 10 curated swatches plus a custom color. Colors that fail the contrast check are shown disabled with the reason on hover, rather than silently hidden as they are today.

## Data model

**Documents stay self-contained.** A file holds every resolved value plus a reference to where they came from, so it renders identically on a computer that has never seen the style.

```ts
// publishing (V2), additions
styleRef?: { id: string; name: string; revision: string }   // "builtin:conference" | "user:<uuid>"
style?: DesignTokens          // full token set, materialized on apply (was: partial overrides)
// layout values keep their existing flat fields: fontSize, lineSpacing, justify,
// paperSize, margin, columns, headingNumbering, chapterBreaks, equationNumbering,
// pageNumbers, header, headerSection, footer
```

```ts
// ~/.config/underleaf/styles/<id>.json  (next to templates/)
interface SavedStyle {
  id: string; name: string; description?: string
  revision: string             // content hash, like templateRevision
  values: StyleValues          // DesignTokens + the layout fields above
  updatedAt: number
}
```

- `StyleValues` is one Zod schema in `packages/document-core/src/style.ts` (replacing `theme.ts` + `publishing-templates.ts`): tokens, layout fields, and their option lists. `resolveTheme` keeps its signature, so print CSS, the editor sheet and charts are unaffected.
- "Modified" = `diff(documentValues, styleValues)`, computed in the panel. The reference is never trusted for rendering.
- Migration on read (pure, in document-core): `theme` + `style` overrides + legacy `fontFamily`/`accentColor` + the matching template become `styleRef` (`builtin:legacy-<id>` for the dark themes) + materialized values. It's written back only on the next normal save.
- Local API: `GET/POST /api/local/styles`, `PUT/DELETE /api/local/styles/:id`, same-origin like the rest. Default style lives in the existing settings file.
- CLI: `underleaf styles list | show | save --from <doc> | apply | export | import | delete`; `presets` becomes an alias for `styles`. MCP: `underleaf_read` gains `styles_list`. `updatePublishing` accepts `style: "<id>"` and partial token values as today. Saving a style is an `underleaf_template`-style action. The agent guide explains the "style vs this document" rule.
- Format specs can name a style that satisfies them (`generic-conference-two-column` → Conference), so `check --against` can suggest "apply Conference".

## Decisions (taken as recommended)

1. **Applying a style changes the fonts.** Today a style keeps your fonts. In this model fonts are part of the style, because otherwise "Humanities" isn't Humanities. The "I picked a font and don't want to lose it" case is handled by the *replace your changes?* prompt and by saving your own style.
2. **No dark pages at all**, including for screen-only PDFs. If screen-first documents matter later, a "dark mode" belongs in the reader or slides output, not as paper color.
3. **Saved styles don't restyle existing documents** until you accept the update in each one.

## Build order

1. `style.ts` model, migration, new built-in set, tests (document-core; pure).
2. Merge Style + Page tabs: current style card, customize groups with change dots, "This document" section.
3. Local style library (runtime-node store + API), Save / Update / Revert.
4. Gallery flyout with rendered thumbnails and hover preview.
5. Home screen "New document" with style, default style setting.
6. CLI `styles`, MCP actions, guide and help text, `docs/underleaf-cli-guide.md` regenerated.
7. Export / import `.underleaf-style`.
