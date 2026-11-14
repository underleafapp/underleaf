import { z } from "zod"

/**
 * A format spec: the rules a document must satisfy before it is submitted
 * (page, type, length, structure, integrity). Specs are plain JSON so a person
 * or an agent can write one from a call for papers or a style sheet.
 *
 * Every rule is optional; a rule that is absent is not checked. Font and
 * citation style values are plain strings so this contract stays free of the
 * document model; the evaluator in `document-core` compares them.
 */

const RANGE = z.object({
  min: z.number().positive().optional(),
  max: z.number().positive().optional(),
}).strict().refine((range) => range.min !== undefined || range.max !== undefined, { message: "Give min, max or both." })
  .refine((range) => range.min === undefined || range.max === undefined || range.min <= range.max, { message: "min must not exceed max." })

const COUNT = z.number().int().positive().max(1_000_000)
const ID = z.string().trim().min(1).max(64)

export const FORMAT_SPEC_FRONT_MATTER_FIELDS = ["title", "authors", "abstract", "keywords"] as const

export const FORMAT_SPEC_SCHEMA = z.object({
  id: z.string().trim().regex(/^[a-z0-9][a-z0-9-]{0,63}$/, "Use a lowercase slug such as my-journal."),
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(1000).optional(),
  /** Where the rules were taken from. Required for any spec that names an institution; optional for generic ones. */
  source: z.object({
    url: z.string().url().max(2000),
    retrieved: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD."),
  }).strict().optional(),
  page: z.object({
    /** Allowed paper size ids, such as "a4" or "us-letter". */
    sizes: z.array(ID).min(1).max(10).optional(),
    /** Page margin in millimetres. `exact` must match the document's margin. */
    margin: z.object({
      minMm: z.number().nonnegative().max(200).optional(),
      exactMm: z.number().nonnegative().max(200).optional(),
    }).strict().refine((margin) => margin.minMm !== undefined || margin.exactMm !== undefined, { message: "Give minMm, exactMm or both." }).optional(),
    columns: z.union([z.literal(1), z.literal(2)]).optional(),
  }).strict().optional(),
  type: z.object({
    /** Allowed body font ids from the font catalog (see `fonts`). */
    fonts: z.array(ID).min(1).max(50).optional(),
    fontSizePt: RANGE.optional(),
    /** Line height as a multiple of the font size (1.5 = one and a half spacing). */
    lineHeight: RANGE.optional(),
  }).strict().optional(),
  length: z.object({
    maxPages: COUNT.optional(),
    maxAbstractWords: COUNT.optional(),
    /** Words in the body blocks; the bibliography and front matter are not counted. */
    maxWords: COUNT.optional(),
  }).strict().optional(),
  structure: z.object({
    frontMatter: z.array(z.enum(FORMAT_SPEC_FRONT_MATTER_FIELDS)).max(4).optional(),
    /** Heading texts that must appear, matched case-insensitively and ignoring numbering. */
    headings: z.array(z.string().trim().min(1).max(200)).max(50).optional(),
    bibliography: z.boolean().optional(),
    /** Required bibliography style id, such as "ieee". */
    citationStyle: ID.optional(),
  }).strict().optional(),
  integrity: z.object({
    noUnresolvedReferences: z.boolean().optional(),
    noLayoutOverflow: z.boolean().optional(),
    captions: z.boolean().optional(),
  }).strict().optional(),
}).strict()

export type FormatSpec = z.infer<typeof FORMAT_SPEC_SCHEMA>
