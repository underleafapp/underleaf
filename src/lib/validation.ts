import { z } from "zod"
import type { Block } from "@/types/block"
import { ALL_BLOCK_TYPES } from "@/types/block"
import type { PdfOptions } from "@/lib/api"

const hexColor = z.string().regex(/^(#[0-9a-fA-F]{3,6}|)$/, "Must be a valid hex color")

// Deliberately permissive: an unknown font value must never fail a block's
// schema and drop user data. Render-time resolution (resolveFontFamily)
// falls back to the document font for anything unresolvable.
const fontFamilyField = z.string().max(64).optional()

// Cover page is document-level configuration on PdfOptions, not a block.
// Permissive like every other schema: unknown fields pass through and
// unresolvable fonts fall back at render time instead of failing validation.
export const CoverPageSchema = z.object({
  enabled: z.boolean().default(false),
  title: z.string().default(""),
  author: z.string().default(""),
  subject: z.string().default(""),
  date: z.string().default(""),
  college: z.string().default(""),
  registrationNumber: z.string().default(""),
  lines: z.array(z.object({ label: z.string().default(""), value: z.string().default("") })).default([]),
  variant: z.enum(["centered", "minimal", "academic"]).optional(),
  fontFamily: fontFamilyField,
}).passthrough()

export const HeadingBlockSchema = z.object({
  text: z.string().default(""),
  level: z.coerce.number().int().min(1).max(6).optional().default(1),
  variant: z.string().optional(),
  accentColor: z.string().optional(),
  label: z.string().optional(),
  fontFamily: fontFamilyField,
}).passthrough()

export const ParagraphBlockSchema = z.object({
  content: z.string().default(""),
  alignment: z.enum(["left", "center", "right"]).optional().default("left"),
  fontFamily: fontFamilyField,
}).passthrough()

export const SectionBlockSchema = z.object({
  heading: z.string().default(""),
  content: z.string().default(""),
  variant: z.string().optional(),
  level: z.coerce.number().int().min(1).max(6).optional().default(1),
  alignment: z.enum(["left", "center", "right"]).optional().default("left"),
  columns: z.coerce.number().int().min(1).max(3).optional(),
  label: z.string().optional(),
  backgroundColor: z.string().optional(),
  accentColor: z.string().optional(),
  fontFamily: fontFamilyField,
}).passthrough()

export const CodeBlockSchema = z.object({
  language: z.string().default("python"),
  code: z.string().default(""),
  variant: z.string().optional(),
  backgroundColor: z.string().optional(),
}).passthrough()

const CropRectSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  width: z.number().min(0.01).max(1),
  height: z.number().min(0.01).max(1),
})

export const ImageBlockSchema = z.object({
  file: z.custom<File | null>().nullable().optional(),
  preview: z.string().default(""),
  caption: z.string().default(""),
  width: z.string().default("100%"),
  alignment: z.enum(["left", "center", "right"]).optional().default("center"),
  borderRadius: z.coerce.number().min(0).max(50).optional().default(0),
  label: z.string().optional(),
  borderColor: z.string().optional(),
  borderWidth: z.coerce.number().min(0).max(20).optional(),
  crop: CropRectSchema.optional(),
}).passthrough()

export const StoredImageBlockSchema = z.object({
  caption: z.string().default(""),
  width: z.string().default("100%"),
  alignment: z.enum(["left", "center", "right"]).optional().default("center"),
  borderRadius: z.coerce.number().min(0).max(50).optional().default(0),
  label: z.string().optional(),
  borderColor: z.string().optional(),
  borderWidth: z.coerce.number().min(0).max(20).optional(),
  crop: CropRectSchema.optional(),
}).passthrough()

export const ProblemBlockSchema = z.object({
  number: z.coerce.number().default(1),
  question: z.string().default(""),
  solution: z.string().default(""),
  variant: z.string().optional(),
  fontFamily: fontFamilyField,
}).passthrough()

export const TableBlockSchema = z.object({
  caption: z.string().default(""),
  headers: z.array(z.string()).default([]),
  rows: z.array(z.array(z.string())).default([]),
  showHeader: z.boolean().optional(),
  variant: z.string().optional(),
}).passthrough()

export const TocBlockSchema = z.object({
  title: z.string().default("Table of Contents"),
}).passthrough()

export const AppendixBlockSchema = z.object({
  title: z.string().default(""),
  content: z.string().default(""),
  fontFamily: fontFamilyField,
}).passthrough()

export const HrBlockSchema = z.object({
  variant: z.string().optional().default(""),
}).passthrough()

export const PageBreakBlockSchema = z.object({}).passthrough()

export const MathBlockSchema = z.object({
  equation: z.string().default(""),
  isBlock: z.coerce.boolean().default(true),
  caption: z.string().default(""),
  label: z.string().optional(),
}).passthrough()

export const BarChartBlockSchema = z.object({
  title: z.string().default(""),
  labels: z.array(z.string()).default([]),
  datasets: z.array(z.object({ label: z.string().default(""), data: z.array(z.coerce.number()).default([]) })).default([]),
  caption: z.string().default(""),
  colors: z.array(z.string()).default([]),
  alignment: z.enum(["left", "center", "right"]).optional().default("center"),
  barBorderRadius: z.coerce.number().optional().default(0),
  showValues: z.coerce.boolean().optional().default(false),
}).passthrough()

export const MermaidThemeEnum = z.enum(["default", "neutral", "forest", "dark"])

export const MermaidBlockSchema = z.object({
  source: z.string().default(""),
  caption: z.string().default(""),
  alignment: z.enum(["left", "center", "right"]).optional().default("center"),
  width: z.string().default("100%"),
  theme: MermaidThemeEnum.optional(),
  label: z.string().optional(),
}).passthrough()

// The core of a drawesome Stroke is validated structurally; unknown future
// fields pass through so a newer client's drawings keep round-tripping.
// The checks mirror isUsableStroke in lib/drawing.ts so anything the renderer
// accepts is persistable and vice versa (z.number() rejects NaN/Infinity in
// Zod 4, matching the renderer's finiteness requirement).
export const DrawingStrokeSchema = z.object({
  id: z.number(),
  pen: z.string(),
  color: z.string(),
  size: z.number(),
  opacity: z.number(),
  points: z.array(z.tuple([z.number(), z.number()]).rest(z.number())).min(1),
  shape: z.unknown().optional(),
  erase: z.boolean().optional(),
}).passthrough()

export const DrawingBlockSchema = z.object({
  strokes: z.array(DrawingStrokeSchema).default([]),
  caption: z.string().default(""),
  alignment: z.enum(["left", "center", "right"]).optional().default("center"),
  width: z.string().default("100%"),
  label: z.string().optional(),
}).passthrough()

export const CalloutVariantEnum = z.enum(["info", "warning", "tip", "danger", "note"])

export const CalloutBlockSchema = z.object({
  content: z.string().default(""),
  variant: CalloutVariantEnum.default("info"),
  fontFamily: fontFamilyField,
}).passthrough()

export const BlockquoteVariantEnum = z.enum(["bordered", "minimal"])

export const BlockquoteBlockSchema = z.object({
  quote: z.string().default(""),
  citation: z.string().optional().default(""),
  variant: BlockquoteVariantEnum.default("bordered"),
  accentColor: z.string().optional(),
  fontFamily: fontFamilyField,
}).passthrough()

export const DefinitionVariantEnum = z.enum(["inline", "card"])

export const DefinitionBlockSchema = z.object({
  term: z.string().default(""),
  definition: z.string().default(""),
  variant: DefinitionVariantEnum.default("inline"),
  cardBackground: z.string().optional(),
  fontFamily: fontFamilyField,
}).passthrough()

export const ContactLayoutEnum = z.enum(["horizontal", "stacked"])

export const ContactBlockSchema = z.object({
  name: z.string().default(""),
  title: z.string().default(""),
  email: z.string().default(""),
  phone: z.string().default(""),
  location: z.string().default(""),
  links: z.array(z.object({ label: z.string().default(""), url: z.string().default("") })).default([]),
  layout: ContactLayoutEnum.default("horizontal"),
  fontFamily: fontFamilyField,
}).passthrough()

export const ExperienceBlockSchema = z.object({
  company: z.string().default(""),
  location: z.string().default(""),
  role: z.string().default(""),
  startDate: z.string().default(""),
  endDate: z.string().default(""),
  isCurrent: z.boolean().default(false),
  description: z.string().default(""),
  bullets: z.array(z.string()).default([""]),
  technologies: z.array(z.string()).default([]),
  fontFamily: fontFamilyField,
}).passthrough()

export const EducationBlockSchema = z.object({
  school: z.string().default(""),
  degree: z.string().default(""),
  field: z.string().default(""),
  startDate: z.string().default(""),
  endDate: z.string().default(""),
  gpa: z.string().default(""),
  honors: z.string().default(""),
  relevantCoursework: z.string().default(""),
  fontFamily: fontFamilyField,
}).passthrough()

export const ProjectBlockSchema = z.object({
  name: z.string().default(""),
  role: z.string().default(""),
  url: z.string().default(""),
  description: z.string().default(""),
  technologies: z.array(z.string()).default([]),
  bullets: z.array(z.string()).default([""]),
  startDate: z.string().default(""),
  endDate: z.string().default(""),
  fontFamily: fontFamilyField,
}).passthrough()

export const ShapeTypeEnum = z.enum(["rect", "circle", "line"])

export const ShapeBlockSchema = z.object({
  shapeType: ShapeTypeEnum.default("rect"),
  width: z.string().default("100%"),
  height: z.string().default("50pt"),
  fill: z.string().default(""),
  stroke: z.string().default("#000000"),
  strokeWidth: z.coerce.number().default(1),
}).passthrough()

export const ListBlockSchema = z.object({
  ordered: z.boolean().default(false),
  items: z.array(z.string()).default([""]),
  start: z.coerce.number().optional().default(1),
  fontFamily: fontFamilyField,
}).passthrough()

export const FootnoteBlockSchema = z.object({
  content: z.string().default(""),
  label: z.string().optional(),
  fontFamily: fontFamilyField,
}).passthrough()

export const RefBlockSchema = z.object({
  target: z.string().default(""),
  supplement: z.string().optional(),
}).passthrough()

export const BibliographyEntrySchema = z.object({
  key: z.string().default(""),
  title: z.string().default(""),
  author: z.string().default(""),
  year: z.string().default(""),
  publisher: z.string().optional(),
  journal: z.string().optional(),
  volume: z.string().optional(),
  issue: z.string().optional(),
  pages: z.string().optional(),
  url: z.string().optional(),
  doi: z.string().optional(),
})

export const BibliographyBlockSchema = z.object({
  title: z.string().default("References"),
  entries: z.array(BibliographyEntrySchema).default([]),
}).passthrough()

const commonBlockFields = {
  id: z.string(),
  name: z.string().optional(),
  disabled: z.boolean().optional(),
}

export const StoredBlockSchema: z.ZodType<any> = z.discriminatedUnion("type", [
  z.object({ ...commonBlockFields, type: z.literal("heading"), data: HeadingBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("paragraph"), data: ParagraphBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("section"), data: SectionBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("code"), data: CodeBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("image"), data: StoredImageBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("problem"), data: ProblemBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("table"), data: TableBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("toc"), data: TocBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("appendix"), data: AppendixBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("hr"), data: HrBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("pagebreak"), data: PageBreakBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("math"), data: MathBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("barchart"), data: BarChartBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("mermaid"), data: MermaidBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("drawing"), data: DrawingBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("callout"), data: CalloutBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("blockquote"), data: BlockquoteBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("definition"), data: DefinitionBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("contact"), data: ContactBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("experience"), data: ExperienceBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("education"), data: EducationBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("project"), data: ProjectBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("shape"), data: ShapeBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("list"), data: ListBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("footnote"), data: FootnoteBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("ref"), data: RefBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("bibliography"), data: BibliographyBlockSchema }),
])

export const BlockTypeEnum = z.enum(ALL_BLOCK_TYPES)

export const BlockSchema: z.ZodType<any> = z.discriminatedUnion("type", [
  z.object({ ...commonBlockFields, type: z.literal("heading"), data: HeadingBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("paragraph"), data: ParagraphBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("section"), data: SectionBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("code"), data: CodeBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("image"), data: ImageBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("problem"), data: ProblemBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("table"), data: TableBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("toc"), data: TocBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("appendix"), data: AppendixBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("hr"), data: HrBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("pagebreak"), data: PageBreakBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("math"), data: MathBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("barchart"), data: BarChartBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("mermaid"), data: MermaidBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("drawing"), data: DrawingBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("callout"), data: CalloutBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("blockquote"), data: BlockquoteBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("definition"), data: DefinitionBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("contact"), data: ContactBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("experience"), data: ExperienceBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("education"), data: EducationBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("project"), data: ProjectBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("shape"), data: ShapeBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("list"), data: ListBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("footnote"), data: FootnoteBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("ref"), data: RefBlockSchema }),
  z.object({ ...commonBlockFields, type: z.literal("bibliography"), data: BibliographyBlockSchema }),
])

export const PdfOptionsSchema = z.object({
  pageNumbers: z.boolean().default(true),
  pageNumberStart: z.number().min(1, "Page start must be 1 or greater").default(1),
  pageNumberOffset: z.number().int().min(0, "Page offset must be 0 or greater").default(0),
  header: z.boolean().default(false),
  footer: z.boolean().default(true),
  syntaxHighlighting: z.boolean().default(true),
  lineNumbers: z.boolean().default(false),
  figureLabels: z.boolean().default(true),
  figureLabelPrefix: z.string().min(1, "Prefix cannot be empty").default("Figure"),
  tableLabels: z.boolean().default(true),
  tableLabelPrefix: z.string().min(1, "Prefix cannot be empty").default("Table"),

  mathLabels: z.boolean().default(true),
  mathLabelPrefix: z.string().min(1, "Prefix cannot be empty").default("Equation"),
  enforceMandatory: z.boolean().default(false),
  showSourceTab: z.boolean().default(false),
  showAgentTab: z.boolean().default(true),
  accentColor: hexColor.default(""),
  margin: z.enum(["compact", "normal", "wide"]).optional(),
  paperSize: z.enum(["a4", "us-letter", "legal", "a3", "a5", "b5"]).optional(),
  fontFamily: z.string().optional(),
  fontSize: z.coerce.number().min(0).max(72).optional(),
  lineSpacing: z.coerce.number().min(0).max(10).optional(),
  justify: z.boolean().optional(),
  customMargins: z.object({ top: z.string().optional(), bottom: z.string().optional(), left: z.string().optional(), right: z.string().optional() }).optional(),
  headingNumbering: z.enum(["1", "1.1", "1.1.1", "I", "I.1", "a", "a.1"]).optional(),
  figureNumbering: z.enum(["1", "1.1", "1.1.1", "I", "I.1", "a", "a.1"]).optional(),
  tableNumbering: z.enum(["1", "1.1", "1.1.1", "I", "I.1", "a", "a.1"]).optional(),
  mathNumbering: z.enum(["1", "1.1", "1.1.1", "I", "I.1", "a", "a.1"]).optional(),
  pdfBookmarks: z.boolean().optional(),
  pdfTitle: z.string().optional(),
  pdfAuthor: z.string().optional(),
  pdfKeywords: z.string().optional(),
  imageCompression: z.object({ enabled: z.boolean(), level: z.number().min(1).max(100).optional() }).optional(),
  coverPage: CoverPageSchema.optional(),
}).passthrough()

export const VariableDefinitionSchema = z.object({
  key: z.string().min(1, "Variable key must not be empty"),
  value: z.string(),
})

// ── .underleaf file format versioning ─────────────────────────

export const UNDERLEAF_FORMAT = "underleaf" as const
export const CURRENT_FORMAT_VERSION = 4
export const MIN_SUPPORTED_VERSION = 1
export const MAX_SUPPORTED_VERSION = 4

export const UnderleafFileSchema = z.object({
  format: z.literal(UNDERLEAF_FORMAT).optional(),
  version: z.number().int().positive(),
  title: z.string(),
  blocks: z.array(StoredBlockSchema),
  pdfOptions: PdfOptionsSchema,
  images: z.record(z.string(), z.string()),
  variables: z.array(VariableDefinitionSchema).default([]),
  agentSessionId: z.string().optional(),
  metadata: z.object({
    createdAt: z.number(),
    updatedAt: z.number(),
    template: z.string().optional(),
  }).passthrough(),
}).passthrough()

export type UnderleafFileData = z.infer<typeof UnderleafFileSchema>

function migrateUnderleafFile(data: Record<string, unknown>): Record<string, unknown> {
  const version = (data.version as number) ?? 1

  if (version < MIN_SUPPORTED_VERSION || version > MAX_SUPPORTED_VERSION) {
    throw new Error(`Unsupported .underleaf version ${version}. Supported: ${MIN_SUPPORTED_VERSION}–${MAX_SUPPORTED_VERSION}`)
  }

  if (version === CURRENT_FORMAT_VERSION) return data

  const migrated = { ...data }
  let currentVersion = version

  // v1 → v2: new block types (shape, list, footnote, ref, bibliography) and
  // new optional fields (columns, label, backgroundColor, borderColor, etc.) were added.
  // All new fields are optional with defaults — no transform needed.
  if (currentVersion === 1) {
    migrated.version = 2
    currentVersion = 2
  }

  // v2 → v3: variables field added
  if (currentVersion === 2) {
    if (!("variables" in migrated)) migrated.variables = []
    migrated.version = 3
    currentVersion = 3
  }

  // v3 → v4: new block type (drawing) and its optional fields were added.
  // All new fields are optional with defaults — no transform needed.
  if (currentVersion === 3) {
    migrated.version = 4
  }

  return migrated
}

export function validateUnderleafFile(raw: unknown): { valid: true; data: UnderleafFileData } | { valid: false; error: string } {
  if (typeof raw !== "object" || raw === null) {
    return { valid: false, error: "File must be a JSON object" }
  }

  let migrated: Record<string, unknown>
  try {
    migrated = migrateUnderleafFile(raw as Record<string, unknown>)
  } catch (e) {
    return { valid: false, error: (e as Error).message }
  }

  const result = UnderleafFileSchema.safeParse(migrated)
  if (result.success) return { valid: true, data: result.data }

  const firstIssue = result.error.issues[0]
  const path = firstIssue?.path?.join(".") || ""
  return { valid: false, error: firstIssue ? `${path}: ${firstIssue.message}` : "Invalid .underleaf file" }
}

type ValidationResult = {
  valid: boolean
  errors: Record<string, string>
  titleError?: string
}

const KNOWN_TYPES = new Set<string>(ALL_BLOCK_TYPES)

export function validateBlocks(blocks: Block[]): ValidationResult {
  const errors: Record<string, string> = {}

  for (const block of blocks) {
    if (block.disabled) continue
    if (!KNOWN_TYPES.has(block.type)) continue
    const result = BlockSchema.safeParse(block)
    if (!result.success) {
      const issues = (result as any).error?.issues || (result as any).issues || []
      const firstIssue = issues[0]
      if (firstIssue) {
        const path = firstIssue.path?.join(".") || "field"
        errors[block.id] = `${path}: ${firstIssue.message}`
      } else {
        errors[block.id] = "Invalid block data"
      }
    }
  }

  return { valid: Object.keys(errors).length === 0, errors }
}

export function validatePdfOptions(options: Partial<PdfOptions>): Record<string, string> {
  const result = PdfOptionsSchema.safeParse(options)
  const errs: Record<string, string> = {}
  if (!result.success) {
    const issues = (result as any).error?.issues || (result as any).issues || []
    for (const issue of issues) {
      const path = issue.path?.join(".") || "unknown"
      errs[path] = issue.message
    }
  }

  // Cover-page rules that depend on other options (schema can't express
  // the enforceMandatory interaction). Keys use the coverPage.* path so the
  // export dialog can highlight the exact field.
  const cover = options.coverPage
  if (cover?.enabled) {
    if (options.enforceMandatory) {
      if (!cover.title?.trim()) errs["coverPage.title"] = "Title is required"
      if (!cover.author?.trim()) errs["coverPage.author"] = "Author is required"
    }
    if ((cover.lines?.length ?? 0) > 20) {
      errs["coverPage.lines"] = "Cover pages support at most 20 custom lines"
    }
  }

  return errs
}

const IMAGE_EXTENSIONS = new Set(["jpg", "jpeg", "png", "gif", "webp", "svg", "heic", "heif"])

function isImageByExtension(file: File): boolean {
  const ext = file.name.split(".").pop()?.toLowerCase()
  return ext ? IMAGE_EXTENSIONS.has(ext) : false
}

const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/svg+xml",
  "image/heic",
  "image/heif",
])

export function isImageFile(file: File): boolean {
  return ALLOWED_IMAGE_TYPES.has(file.type) || isImageByExtension(file)
}

export function validateImageFile(file: File): string | null {
  const maxSize = 20 * 1024 * 1024
  if (file.size > maxSize) return "Image must be smaller than 20MB"
  if (!isImageFile(file)) return "Unsupported image type. Use JPEG, PNG, GIF, WebP, SVG, or HEIC"
  return null
}

export function validatePdfFile(file: File): string | null {
  const maxSize = 50 * 1024 * 1024
  if (file.size > maxSize) return "PDF must be smaller than 50MB"
  if (file.type !== "application/pdf") return "Unsupported file type"
  return null
}

export function validateDocxFile(file: File): string | null {
  const maxSize = 25 * 1024 * 1024
  if (file.size > maxSize) return "Word document must be smaller than 25MB"
  const validTypes = [
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ]
  if (!validTypes.includes(file.type) && !file.name.endsWith(".docx")) {
    return "Unsupported file type. Use .docx files"
  }
  return null
}

export function validateChartData(labels: string[], datasets: { label: string; data: number[] }[]): string | null {
  if (labels.length === 0) return "At least one label is required"
  if (datasets.length === 0) return "At least one dataset is required"
  for (const ds of datasets) {
    if (typeof ds.label !== "string" || !ds.label.trim()) return "All datasets must have a label"
    if (!Array.isArray(ds.data) || ds.data.length !== labels.length) return `Dataset "${ds.label}" must have ${labels.length} data points`
  }
  return null
}
