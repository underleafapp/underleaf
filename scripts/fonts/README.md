# Font catalog pipeline

Underleaf ships a curated set of open-source fonts. Every font is bundled in
`public/fonts/catalog/<id>/` (latin-subsetted static TTFs per family) and
preloaded into the Typst WASM compiler at page load. Standard families ship
regular, bold, italic and bold-italic faces; display families may declare only
the faces they provide.

## Single source of truth

`src/lib/fonts.ts` — the `FONT_CATALOG` array. It drives:

- the compiler preload list (`catalogFontUrls()` in `src/lib/typst.ts`),
- the doc-level and per-block font pickers,
- render-time resolution (`resolveFontFamily`),
- the editor mirroring `@font-face` declarations (declared in
  `src/fonts.css`, kept in sync by a test).

## Adding a family

1. Add an entry to `FONT_CATALOG` in `src/lib/fonts.ts` with unique `id`,
   the exact Typst family name, category, and the four file paths under
   `public/fonts/catalog/<id>/`.
2. Add the google/fonts repo dir to `source` (e.g.
   `https://github.com/google/fonts/tree/main/ofl/lora`).
3. Run the pipeline below to fetch, build and verify the files.
4. Re-generate `src/fonts.css` from `FONT_CATALOG` (one @font-face block per
   face, family names exactly as declared in `fonts.ts` — the editor UI
   mirrors the PDF fonts through it). There is no generator script: update
   it by hand and let `src/lib/fonts.test.ts` enforce the sync.
5. `bun run test:run src/lib/fonts.test.ts` + `src/lib/fonts-wasm.test.ts`
   must pass (the wasm test proves the family actually renders).

## Pipeline

```
pip3 install fonttools            # once
bun scripts/fonts/acquire.mjs     # fetch from google/fonts + build + verify
```

`acquire.mjs` (bun):

1. reads `FONT_CATALOG` from `src/lib/fonts.ts`,
2. downloads the upstream variable fonts (or statics, for families that only
   ship statics like ibm-plex-mono) plus the OFL license into
   `.fonts-work/` (gitignored),
3. writes a manifest and runs `build.py`.

`build.py` (python, requires fontTools):

1. **instantiates** the requested weights (400/700) from variable fonts with
   `varLib.instancer` (the WASM compiler ignores variable axes, so static
   faces are required — verified by `fonts-wasm.test.ts`),
2. **normalizes name tables** so every face of a family shares one canonical
   family name (google-fonts instances sometimes embed the weight, e.g.
   "Source Sans 3 ExtraLight"),
3. **subsets** to the standard Google latin unicode range
   (`pyftsubset`), keeping layout features,
4. **verifies** every output: family name, `usWeightClass`, italic flag,
   glyph count and file size. Any mismatch fails the build.

## Notes

- The WASM compiler (typst-ts-web-compiler 0.7.0) supports TTF/OTF only —
  WOFF2 and variable-font weight axes do **not** work (proved experimentally
  in `src/lib/fonts-wasm.test.ts`). Do not switch formats.
- The subset range matches what Google Fonts serves as `/* latin */`. Text
  outside it (Cyrillic, CJK, math) falls back to the embedded fonts.
- Licensing: every family is SIL OFL 1.1; the license text is committed next
  to the fonts. Keep it when replacing files.
