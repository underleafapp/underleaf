import { useEffect, useMemo, useState } from "react"
import type { PublishingSettings } from "@/editor/document/schema"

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
}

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
  }
}

/** PDF options belong to this export session and never mutate saved metadata. */
export function useExportPublishing(saved: PublishingSettings, documentId: string, open: boolean, pdf: boolean) {
  const [override, setOverride] = useState<{ documentId: string; cover: CoverPageForm } | null>(null)
  useEffect(() => { setOverride(null) }, [documentId, open])
  const cover = useMemo(() => override?.documentId === documentId ? override.cover : readCoverPage(saved.coverPage), [documentId, override, saved.coverPage])
  const publishing = useMemo(() => pdf && override?.documentId === documentId
    ? { ...saved, coverPage: { ...saved.coverPage, ...override.cover } } : saved, [documentId, override, pdf, saved])
  const change = (update: (current: CoverPageForm) => CoverPageForm) => setOverride(current => ({
    documentId,
    cover: update(current?.documentId === documentId ? current.cover : readCoverPage(saved.coverPage)),
  }))
  return {
    publishing, cover,
    updateCover: (patch: Partial<CoverPageForm>) => change(current => ({ ...current, ...patch })),
    updateCoverLines: (update: (lines: CoverLine[]) => CoverLine[]) => change(current => ({ ...current, lines: update(current.lines) })),
  }
}
