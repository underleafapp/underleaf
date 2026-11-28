import { digest } from "./digest"

/** Editable template fields shared by website, agent API, and local transports. */
export interface TemplateRevisionInput {
  name: string
  description?: string
  content: unknown
  pdfDefaults?: unknown
  variables?: unknown
  styleDefaults?: unknown
  preamble?: string
}
export async function templateRevision(template: TemplateRevisionInput): Promise<string> {
  return `sha256:${await digest({
    name: template.name, description: template.description ?? "", content: template.content,
    pdfDefaults: template.pdfDefaults ?? {}, variables: template.variables ?? [],
    styleDefaults: template.styleDefaults ?? {}, preamble: template.preamble ?? "",
  })}`
}
