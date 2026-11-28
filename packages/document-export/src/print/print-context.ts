import type { PublishingSettings } from "@underleaf/document-core/schema"
import { computeReferenceNumbering, type ReferenceNumbering } from "@underleaf/document-core/numbering"

/**
 * Document-wide facts the print components need: publishing settings and the
 * numbering pass (headings, figures, tables, equations, theorems, citations).
 * Computed once per render and looked up from any component by its editor.
 */
export interface PrintContext {
  publishing: PublishingSettings
  numbering: ReferenceNumbering
  title: string
}

const contexts = new WeakMap<object, PrintContext>()

export function createPrintContext(content: unknown, publishing: PublishingSettings, title: string): PrintContext {
  return {
    publishing,
    title,
    numbering: computeReferenceNumbering(content, {
      headingNumbering: typeof publishing.headingNumbering === "string" ? publishing.headingNumbering : undefined,
      equationNumbering: publishing.equationNumbering,
    }),
  }
}

export function attachPrintContext(editor: object, context: PrintContext): void {
  contexts.set(editor, context)
}

/** The print context of the editor being rendered; undefined outside a print render. */
export function printContextOf(editor: unknown): PrintContext | undefined {
  return typeof editor === "object" && editor !== null ? contexts.get(editor) : undefined
}
