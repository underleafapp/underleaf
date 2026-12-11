# Stageshow kit (vendored)

The React kit from the [stageshow skill](https://github.com/benjitaylor/skills/tree/main/stageshow)
(v1.1.1, commit 299140f), MIT licensed (see `LICENSE`). It draws the landing
page's product demo (`src/components/landing/hero-demo/`).

Local changes:

- `kit/parts/Icon.tsx` draws its glyphs with Phosphor (the site's icon set)
  instead of lucide-react, which this project does not depend on.
- `kit/phone.tsx` drops an unused import so it passes `tsc` here.
- `kit/stage.css` writes its unlayered guards with `:where()` instead of `:is()`, so the production build's `:-webkit-any()` fallback cannot raise their specificity.

Import parts from their own files (not `kit/index.ts`), so only the CSS of the
parts in use is bundled. The kit lives under a `kit/` folder because the skill's
filming checks (`scripts/film.mjs`) recognize kit stylesheets by that path.
