export type CoverLine = { label: string; value: string }
export type CoverPageForm = {
  enabled: boolean
  title: string
  author: string
  subject: string
  date: string
  college: string
  registrationNumber: string
  lines: CoverLine[]
  variant: "centered" | "minimal" | "academic"
  fontFamily?: string
  logo?: string
}

export const COVER_LAYOUTS = [
  { value: "centered", label: "Centered" },
  { value: "minimal", label: "Minimal" },
  { value: "academic", label: "Academic" },
] as const

/** `publishing.coverPage` as form fields; anything malformed reads as empty. */
export function readCoverPage(value: unknown): CoverPageForm {
  const source = value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : {}
  const string = (key: string) => typeof source[key] === "string" ? source[key] as string : ""
  const lines = Array.isArray(source.lines) ? source.lines.flatMap((line): CoverLine[] => {
    if (line === null || typeof line !== "object" || Array.isArray(line)) return []
    const entry = line as Record<string, unknown>
    return [{ label: typeof entry.label === "string" ? entry.label : "", value: typeof entry.value === "string" ? entry.value : "" }]
  }) : []
  return {
    enabled: source.enabled === true, title: string("title"), author: string("author"),
    subject: string("subject"), date: string("date"), college: string("college"),
    registrationNumber: string("registrationNumber"), lines,
    variant: source.variant === "minimal" || source.variant === "academic" ? source.variant : "centered",
    ...(typeof source.fontFamily === "string" ? { fontFamily: source.fontFamily } : {}),
    ...(typeof source.logo === "string" && source.logo ? { logo: source.logo } : {}),
  }
}
