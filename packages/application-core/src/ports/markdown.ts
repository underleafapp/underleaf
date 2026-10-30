type MaybePromise<T> = T | Promise<T>

/** One top-level block of Underleaf Markdown. */
export interface CompactBlock {
  markdown: string
  /** Separator after the previous block: list items are tight, everything else is a paragraph break. */
  joinPrevious: "\n" | "\n\n"
}

/** Renders native blocks as Underleaf Markdown; supplied by the runtime that owns the Markdown codec. */
export interface CompactReadRenderer {
  render(nodes: readonly unknown[], context: { documentIds: ReadonlySet<string> }): MaybePromise<readonly CompactBlock[]>
}
