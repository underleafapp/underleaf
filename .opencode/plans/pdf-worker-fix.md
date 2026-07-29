# PDF Worker Fix — Plan

## Root Cause

The module-scoped `workerSrc` override in `pdfjs-setup.ts` runs in the **main entry chunk** (`index-D6NF6cO5.js`). When the user navigates to the new document route, a lazy chunk (`new-BXTurLyh.js`) loads react-pdf's module code which resets `GlobalWorkerOptions.workerSrc = "pdf.worker.mjs"`, overwriting our earlier override.

## Fix

Move the override into the **same lazy chunk** where react-pdf's reset runs. Since Rollup orders modules with dependencies first, our module-scope code runs **after** react-pdf's reset, ensuring the correct URL sticks.

### Files to change

| File | Change |
|---|---|
| `src/lib/pdfjs-setup.ts` | Keep `ensurePdfjsWorker()` function + its module-scope call (sets workerSrc in main chunk too, benign) |
| `src/main.tsx:13` | Remove `import "@/lib/pdfjs-setup"` — main chunk override doesn't help, and this prevents it from seeding the worker file URL in the wrong chunk |
| `src/components/pdf-viewer.tsx` | Add `import { ensurePdfjsWorker }` + module-scope call (runs in lazy chunk, AFTER react-pdf reset) |
| `src/components/equation-pdf-preview.tsx` | Same as pdf-viewer |
| `src/lib/pdf-extract.ts` | Same as pdf-viewer |
| `src/lib/ocr.ts:4-8` | Update `getPdfjs()` to also import and call `ensurePdfjsWorker` after dynamic import of react-pdf |

### Verification

1. `bun run typecheck`
2. `bun run test:run`
3. `bun run build`
4. In built `dist/assets/new-BXTurLyh.js`, verify our override (`Mo.workerSrc = "/assets/pdf.worker.min-..."`) appears **after** react-pdf's reset (`y_.workerSrc = "pdf.worker.mjs"`)
