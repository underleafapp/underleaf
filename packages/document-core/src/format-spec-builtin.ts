import { FORMAT_SPEC_SCHEMA, type FormatSpec } from "@underleaf/contracts/format-spec"

/**
 * Generic format specs that match the page templates. They name no publisher,
 * funder or university and carry no `source`: the limits are ordinary
 * defaults to start from, not any institution's rules. Copy one to a JSON file
 * and tighten it for a real call; a spec that names an institution must cite
 * the public page its rules came from.
 */

const INTEGRITY = { noUnresolvedReferences: true, noLayoutOverflow: true, captions: true } as const

const SPECS: readonly FormatSpec[] = [
  {
    id: "generic-article",
    name: "Generic article",
    description: "One column, 10-12 pt, A4 or US Letter, abstract up to 300 words. Matches the Article template.",
    page: { sizes: ["a4", "us-letter"], margin: { minMm: 20 }, columns: 1 },
    type: { fontSizePt: { min: 10, max: 12 }, lineHeight: { min: 1.2 } },
    length: { maxAbstractWords: 300 },
    structure: { frontMatter: ["title", "authors", "abstract"] },
    integrity: INTEGRITY,
  },
  {
    id: "generic-conference-two-column",
    name: "Generic two-column conference paper",
    description: "Two columns, 9-11 pt, A4 or US Letter, abstract up to 250 words, at most 10 pages, bibliography required. Matches the Conference paper template.",
    page: { sizes: ["a4", "us-letter"], margin: { minMm: 15 }, columns: 2 },
    type: { fontSizePt: { min: 9, max: 11 }, lineHeight: { min: 1.1 } },
    length: { maxPages: 10, maxAbstractWords: 250 },
    structure: { frontMatter: ["title", "authors", "abstract", "keywords"], bibliography: true },
    integrity: INTEGRITY,
  },
  {
    id: "generic-thesis",
    name: "Generic thesis",
    description: "One column, 11-12 pt, wide margins, line height at least 1.4, abstract up to 350 words, bibliography required. Matches the Thesis template.",
    page: { sizes: ["a4", "us-letter"], margin: { minMm: 30 }, columns: 1 },
    type: { fontSizePt: { min: 11, max: 12 }, lineHeight: { min: 1.4 } },
    length: { maxAbstractWords: 350 },
    structure: { frontMatter: ["title", "authors", "abstract"], bibliography: true },
    integrity: INTEGRITY,
  },
].map((spec) => FORMAT_SPEC_SCHEMA.parse(spec))

export const BUILTIN_FORMAT_SPECS: readonly FormatSpec[] = Object.freeze(SPECS)

export function builtinFormatSpec(id: string): FormatSpec | undefined {
  return BUILTIN_FORMAT_SPECS.find((spec) => spec.id === id)
}
