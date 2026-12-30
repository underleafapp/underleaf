import type { BibliographyEntry, CitationStyle } from "./references"

export interface CitationGroup {
  keys: readonly string[]
  locator?: string
  prose?: boolean
}

export interface CitationOutput {
  labels: readonly string[]
  bibliography: readonly { key: string; html: string }[]
}

export type CitationFormatter = (entries: ReadonlyMap<string, BibliographyEntry>, groups: readonly CitationGroup[]) => CitationOutput

export function isNumericCitationStyle(style: CitationStyle): boolean {
  return style === "ieee" || style === "vancouver" || style === "nature" ||
    style === "american-physics-society" || style === "association-for-computing-machinery" || style === "springer-basic"
}

const loading = new Map<CitationStyle, Promise<CitationFormatter>>()
const loaded = new Map<CitationStyle, CitationFormatter>()

export function getCitationStyle(style: CitationStyle): CitationFormatter | undefined {
  return loaded.get(style)
}

export function loadCitationStyle(style: CitationStyle): Promise<CitationFormatter> {
  let pending = loading.get(style)
  if (!pending) {
    pending = import("./csl-processor").then(({ createCitationFormatter }) => createCitationFormatter(style)).then((format) => {
      loaded.set(style, format)
      return format
    }).catch((error: unknown) => {
      loading.delete(style)
      throw error
    })
    loading.set(style, pending)
  }
  return pending
}
