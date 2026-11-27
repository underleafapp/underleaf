import { z } from "zod"
import type { TemplateServicePort, TemplateSummary } from "@underleaf/application-core/runtime-workflows"
import type { DocumentOperationService } from "@underleaf/application-core/operations"
import type { OperationActor } from "@underleaf/application-core/documents"
import { CONTENT_SCHEMA, PUBLISHING_SCHEMA, VARIABLE_SCHEMA } from "@underleaf/document-core/schema"
import { digest } from "@underleaf/document-core/digest"
import { templateRevision } from "@underleaf/document-core/templates"
import { RuntimeError } from "../errors"
import type { LocalTemplate, LocalTemplateStore } from "./local-store"

const templateSchema = z.object({
  id: z.string().min(1).max(128), name: z.string().min(1).max(200), description: z.string().optional().nullable(),
  content: CONTENT_SCHEMA, pdfDefaults: PUBLISHING_SCHEMA.optional(), variables: z.array(VARIABLE_SCHEMA).optional(),
  updatedAt: z.number().optional(),
}).passthrough()
type Template = z.infer<typeof templateSchema>

function normalized(value: Template) {
  return { ...value, description: value.description ?? "", pdfDefaults: value.pdfDefaults ?? {}, variables: value.variables ?? [], styleDefaults: {}, preamble: "" }
}

const fromLocal = (template: LocalTemplate): Template => templateSchema.parse({ ...template, requestHash: undefined })

/** Personal templates kept on this computer. Templates retain native document state. */
export class TemplateService implements TemplateServicePort {
  constructor(private readonly operations: DocumentOperationService, private readonly local: LocalTemplateStore) {}
  private async summary(raw: Template): Promise<TemplateSummary> {
    const template = normalized(raw)
    const timestamp = template.updatedAt ?? 0
    return { id: template.id, title: template.name, description: template.description, updatedAt: new Date(timestamp < 100_000_000_000 ? timestamp * 1000 : timestamp).toISOString(), revision: await templateRevision(template) }
  }
  private async personal() {
    return (await this.local.list()).map(fromLocal)
  }
  async list(request: Parameters<TemplateServicePort["list"]>[0]) {
    if (!Number.isSafeInteger(request.limit) || request.limit < 1 || request.limit > 100) throw new RuntimeError("INVALID_INPUT", "Choose a template page size from 1 to 100.")
    const templates = (await this.personal()).filter(template => !request.query || template.name.toLocaleLowerCase().includes(request.query.toLocaleLowerCase())).sort((a, b) => a.id.localeCompare(b.id))
    const index = request.cursor ? templates.findIndex(template => template.id === request.cursor) + 1 : 0
    if (request.cursor && index === 0) throw new RuntimeError("INVALID_INPUT", "The template cursor changed. Restart the list.")
    const page = templates.slice(index, index + request.limit)
    const truncated = index + page.length < templates.length
    return { templates: await Promise.all(page.map(template => this.summary(template))), truncated, ...(truncated && page.length ? { nextCursor: page[page.length - 1].id } : {}) }
  }
  private async find(templateId: string): Promise<Template> {
    const personal = (await this.personal()).find(template => template.id === templateId)
    if (!personal) throw new RuntimeError("TARGET_NOT_FOUND", "The template does not exist.")
    return normalized(personal)
  }
  async read(request: Parameters<TemplateServicePort["read"]>[0]) {
    const template = await this.find(request.templateId)
    return { summary: await this.summary(template), definition: { title: template.name, description: template.description ?? "", state: { title: template.name, content: template.content, publishing: template.pdfDefaults ?? {}, variables: template.variables ?? [] } } }
  }
  async save(request: Parameters<TemplateServicePort["save"]>[0], _actor: OperationActor) {
    const id = request.templateId ?? `agent-${(await digest(request.operationId)).slice(0, 40)}`
    const template = templateSchema.parse({ id, name: request.definition.title, description: request.definition.description ?? "", content: request.definition.state.content, pdfDefaults: request.definition.state.publishing, variables: request.definition.state.variables })
    const requestHash = await digest({ operationId: request.operationId, id, definition: request.definition, expectedRevision: request.expectedRevision ?? null })
    const saved = await this.local.save({ id, name: template.name, description: template.description ?? "", content: template.content, pdfDefaults: template.pdfDefaults ?? {}, variables: template.variables ?? [], updatedAt: Date.now(), requestHash }, request.expectedRevision)
    return this.summary(fromLocal(saved))
  }
  async delete(request: Parameters<TemplateServicePort["delete"]>[0], _actor: OperationActor) {
    const deleted = await this.local.delete(request.templateId, request.expectedRevision)
    if (!deleted) throw new RuntimeError("TARGET_NOT_FOUND", "The template does not exist.")
    return { templateId: request.templateId, deleted: true as const, operationId: request.operationId, replayed: false }
  }
  async apply(request: Parameters<TemplateServicePort["apply"]>[0], actor: OperationActor, signal?: AbortSignal) {
    const { definition } = await this.read(request)
    return this.operations.apply({ apiVersion: 1, target: request.target, expectedRevision: request.expectedRevision, operationId: request.operationId, operations: [{ name: "replaceDocumentState", args: { state: definition.state } }] }, actor, signal)
  }
}
