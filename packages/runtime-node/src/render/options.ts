import { z } from "zod"
import type { RenderRequest } from "@underleaf/application-core/render"
import { RuntimeError } from "../errors"

export type RenderFormat = RenderRequest["format"]

const noOptionsSchema = z.object({}).strict()
const pdfOptionsSchema = z.object({
  pdfTags: z.boolean().optional(),
  creationTimestamp: z.number().int().nonnegative().max(253_402_300_799).optional(),
}).strict()
const htmlOptionsSchema = z.object({ fontFamily: z.string().trim().min(1).max(128).optional() }).strict()
const publishOptionsSchema = z.object({ description: z.string().trim().min(1).max(300).optional() }).strict()
const docxOptionsSchema = z.object({
  orientation: z.enum(["portrait", "landscape"]).optional(),
  fontFamily: z.string().trim().min(1).max(128).optional(),
  margin: z.enum(["compact", "normal", "wide"]).optional(),
}).strict()

export type PdfRenderOptions = z.infer<typeof pdfOptionsSchema>
export type HtmlRenderOptions = z.infer<typeof htmlOptionsSchema>
export type PublishRenderOptions = z.infer<typeof publishOptionsSchema>
export type DocxRenderOptions = z.infer<typeof docxOptionsSchema>
export type ParsedRenderOptions =
  | { format: "pdf" | "png"; options: PdfRenderOptions }
  | { format: "html"; options: HtmlRenderOptions }
  | { format: "docx"; options: DocxRenderOptions }
  | { format: "markdown" | "latex"; options: Record<string, never> }
  | { format: "web" | "slides" | "email"; options: PublishRenderOptions }
  | { format: "markdown"; options: Record<string, never> }

function parseOptions<T>(
  schema: z.ZodType<T>,
  value: Readonly<Record<string, unknown>> | undefined,
  format: string,
): T {
  const parsed = schema.safeParse(value ?? {})
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]
    const field = firstIssue?.path.map(String).join(".")
    throw new RuntimeError("INVALID_INPUT", `Invalid ${format} render option${field ? ` “${field}”` : ""}: ${firstIssue?.message ?? "unknown option"}.`)
  }
  return parsed.data
}

export function parsePdfRenderOptions(
  value: Readonly<Record<string, unknown>> | undefined,
  format: "pdf" | "png" = "pdf",
): PdfRenderOptions {
  return parseOptions(pdfOptionsSchema, value, format)
}

export function parseHtmlRenderOptions(value: Readonly<Record<string, unknown>> | undefined): HtmlRenderOptions {
  return parseOptions(htmlOptionsSchema, value, "html")
}

export function parseDocxRenderOptions(value: Readonly<Record<string, unknown>> | undefined): DocxRenderOptions {
  return parseOptions(docxOptionsSchema, value, "docx")
}

export function parseRenderOptions(
  format: RenderFormat,
  options?: Readonly<Record<string, unknown>>,
): ParsedRenderOptions {
  switch (format) {
    case "pdf":
    case "png":
      return { format, options: parsePdfRenderOptions(options, format) }
    case "html":
      return { format, options: parseHtmlRenderOptions(options) }
    case "docx":
      return { format, options: parseDocxRenderOptions(options) }
    case "web":
    case "slides":
    case "email":
      return { format, options: parseOptions(publishOptionsSchema, options, format) }
    case "markdown":
    case "latex":
      return { format, options: parseOptions(noOptionsSchema, options, format) }
  }
}

/** Validates format-specific options before a render job reserves resources or enters a queue. */
export function validateRenderOptions(
  format: RenderFormat,
  options?: Readonly<Record<string, unknown>>,
): void {
  parseRenderOptions(format, options)
}
