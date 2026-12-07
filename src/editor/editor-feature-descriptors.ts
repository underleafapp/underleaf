/**
 * Runtime-neutral feature metadata shared by both editor surfaces. Runtime
 * registries bind their own Plate plugins so importing a static codec cannot
 * pull interactive React modules (and their CSS) into the worker.
 */
export interface EditorFeatureDescriptor {
  readonly id: string
  readonly interactiveOnly?: boolean
  readonly staticOnly?: boolean
}

/**
 * The ordered feature vocabulary. Surface registries attach runtime plugins
 * independently, while contract tests can compare both projections against
 * this list without importing React or Plate implementations.
 */
export const EDITOR_FEATURE_DESCRIPTORS = Object.freeze([
  { id: "block-selection", interactiveOnly: true },
  { id: "history", interactiveOnly: true },
  { id: "basic-blocks" },
  { id: "code-block" },
  { id: "table" },
  { id: "toggle" },
  { id: "toc" },
  { id: "media" },
  { id: "callout" },
  { id: "column" },
  { id: "math" },
  { id: "date" },
  { id: "link" },
  { id: "page-break" },
  { id: "custom:mermaid" },
  { id: "custom:drawing" },
  { id: "custom:barchart" },
  { id: "custom:plot" },
  { id: "custom:terminal" },
  { id: "basic-marks" },
  { id: "font" },
  { id: "list" },
  { id: "align" },
  { id: "line-height" },
  { id: "indent", interactiveOnly: true },
  { id: "slash", interactiveOnly: true },
  { id: "autoformat", interactiveOnly: true },
  { id: "dnd", interactiveOnly: true },
  { id: "exit-break", interactiveOnly: true },
  { id: "trailing-block", interactiveOnly: true },
  // Clipboard conversion loads the shared codec on demand. A synchronous
  // Markdown parser on the interactive surface duplicates that ownership.
  { id: "markdown", staticOnly: true },
  { id: "footnote" },
  { id: "references" },
  { id: "theorem" },
  { id: "entry" },
  { id: "floating-toolbar", interactiveOnly: true },
  // The PDF's line breaks drawn on the page (features/typst).
  { id: "typst-lines", interactiveOnly: true },
  // Find in document: the matches drawn on the page (features/find).
  { id: "find", interactiveOnly: true },
  // Blocks with an open comment, tinted on the page (features/comments).
  { id: "comment", interactiveOnly: true },
] as const satisfies readonly EditorFeatureDescriptor[])

/** The closed feature vocabulary shared by every editor surface. */
export type EditorFeatureId = (typeof EDITOR_FEATURE_DESCRIPTORS)[number]["id"]
