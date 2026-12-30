declare module "*.csl?raw" {
  const xml: string
  export default xml
}

declare module "*.xml?raw" {
  const xml: string
  export default xml
}

declare module "citeproc" {
  export interface CiteItem {
    id: string
    label?: string
    locator?: string
    suffix?: string
  }

  export interface Cluster {
    citationID: string
    citationItems: CiteItem[]
    properties: { noteIndex: number; mode?: "composite" | "author-only" }
  }

  export class Engine {
    constructor(system: {
      retrieveLocale: (language: string) => string | false
      retrieveItem: (id: string) => Record<string, unknown>
    }, style: string, language: string, forceLanguage?: boolean)
    opt: { development_extensions: { wrap_url_and_doi: boolean } }
    rebuildProcessorState(citations: Cluster[], mode: "html" | "text"): [string, number, string][]
    makeBibliography(): false | [{ entry_ids: string[][] }, string[]]
  }

  const CSL: { Engine: typeof Engine }
  export default CSL
}
