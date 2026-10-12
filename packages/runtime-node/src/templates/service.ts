import { z } from "zod"
import type { TemplateServicePort, TemplateSummary } from "@underleaf/application-core/runtime-workflows"
import type { DocumentOperationService } from "@underleaf/application-core/operations"
import type { OperationActor } from "@underleaf/application-core/documents"
import { CONTENT_SCHEMA, PUBLISHING_SCHEMA, VARIABLE_SCHEMA } from "@underleaf/document-core/schema"
import { digest } from "@underleaf/document-core/digest"
import { templateRevision } from "@underleaf/document-core/templates"
import { AuthService } from "../auth/service"
import { RuntimeError } from "../errors"

function decodeJson(value: unknown): unknown {
  if (typeof value !== "string") return value
  try { return JSON.parse(value) }
  catch { return value }
}
const templateSchema = z.object({
  id: z.string().min(1).max(128), name: z.string().min(1).max(200), description: z.string().optional().nullable(),
  content: z.preprocess(decodeJson, CONTENT_SCHEMA), pdfDefaults: PUBLISHING_SCHEMA.optional(), variables: z.preprocess(decodeJson, z.array(VARIABLE_SCHEMA).optional()),
  styleDefaults: z.record(z.string(), z.unknown()).optional(), preamble: z.string().optional(),
  updatedAt: z.number().optional(), updated_at: z.number().optional(),
  pdf_defaults: z.preprocess(decodeJson, PUBLISHING_SCHEMA.optional().nullable()), style_defaults: z.preprocess(decodeJson, z.record(z.string(), z.unknown()).optional().nullable()),
}).passthrough()
type Template = z.infer<typeof templateSchema>
const listSchema = z.object({ templates: z.array(templateSchema).max(500) })
const savedSchema = z.object({ template: templateSchema, revision: z.string(), operationId: z.string(), replayed: z.boolean() })

function normalized(value: Template) {
  const publishing = value.pdfDefaults ?? value.pdf_defaults ?? {}
  const styleDefaults = value.styleDefaults ?? value.style_defaults ?? {}
  return { ...value, description: value.description ?? "", pdfDefaults: publishing, variables: value.variables ?? [], styleDefaults, preamble: value.preamble ?? "" }
}

/** Templates retain native state and use the server's guarded write receipts. */
export class TemplateService implements TemplateServicePort {
  constructor(private readonly auth: AuthService, private readonly operations: DocumentOperationService) {}
  private async summary(raw: Template, visibility: TemplateSummary["visibility"] = "personal"): Promise<TemplateSummary> {
    const template = normalized(raw)
    const timestamp = template.updatedAt ?? template.updated_at ?? 0
    return { id: template.id, title: template.name, description: template.description, updatedAt: new Date(timestamp < 100_000_000_000 ? timestamp * 1000 : timestamp).toISOString(), visibility, revision: await templateRevision(template) }
  }
  private async personal(profile: string, signal?: AbortSignal) {
    return (await this.auth.request(profile, "/api/templates", listSchema, { signal })).templates
  }
  async list(request: Parameters<TemplateServicePort["list"]>[0], signal?: AbortSignal) {
    if (!Number.isSafeInteger(request.limit) || request.limit < 1 || request.limit > 100) throw new RuntimeError("INVALID_INPUT", "Choose a template page size from 1 to 100.")
    const templates = (await this.personal(request.profile, signal)).filter(template => !request.query || template.name.toLocaleLowerCase().includes(request.query.toLocaleLowerCase())).sort((a, b) => a.id.localeCompare(b.id))
    const index = request.cursor ? templates.findIndex(template => template.id === request.cursor) + 1 : 0
    if (request.cursor && index === 0) throw new RuntimeError("INVALID_INPUT", "The template cursor changed. Restart the list.")
    const page = templates.slice(index, index + request.limit)
    const truncated = index + page.length < templates.length
    return { templates: await Promise.all(page.map(template => this.summary(template))), truncated, ...(truncated && page.length ? { nextCursor: page[page.length - 1].id } : {}) }
  }
  private async find(profile: string, templateId: string, signal?: AbortSignal): Promise<{ template: Template; visibility: TemplateSummary["visibility"] }> {
    const personal = (await this.personal(profile, signal)).find(template => template.id === templateId)
    if (personal) return { template: normalized(personal), visibility: "personal" }
    const response = await this.auth.request(profile, `/api/templates/marketplace/${encodeURIComponent(templateId)}`, z.object({ template: templateSchema }), { signal })
    return { template: normalized(response.template), visibility: "marketplace" }
  }
  async read(request: Parameters<TemplateServicePort["read"]>[0], signal?: AbortSignal) {
    const { template, visibility } = await this.find(request.profile, request.templateId, signal)
    return { summary: await this.summary(template, visibility), definition: { title: template.name, description: template.description ?? "", state: { title: template.name, content: template.content, publishing: template.pdfDefaults ?? {}, variables: template.variables ?? [] } } }
  }
  async save(request: Parameters<TemplateServicePort["save"]>[0], _actor: OperationActor, signal?: AbortSignal) {
    const id = request.templateId ?? `agent-${(await digest(request.operationId)).slice(0, 40)}`
    const template = templateSchema.parse({ id, name: request.definition.title, description: request.definition.description ?? "", content: request.definition.state.content, pdfDefaults: request.definition.state.publishing, variables: request.definition.state.variables })
    const result = await this.auth.request(request.profile, "/api/templates", savedSchema, { method: "POST", body: { ...template, operationId: request.operationId, ...(request.expectedRevision ? { expectedRevision: request.expectedRevision } : {}) }, signal })
    return this.summary(result.template)
  }
  async delete(request: Parameters<TemplateServicePort["delete"]>[0], _actor: OperationActor, signal?: AbortSignal) {
    const result = await this.auth.request(request.profile, `/api/templates/${encodeURIComponent(request.templateId)}`, z.object({ deleted: z.literal(true), operationId: z.string(), replayed: z.boolean() }), { method: "DELETE", body: { operationId: request.operationId, expectedRevision: request.expectedRevision }, signal })
    return { templateId: request.templateId, ...result }
  }
  async apply(request: Parameters<TemplateServicePort["apply"]>[0], actor: OperationActor, signal?: AbortSignal) {
    const { definition } = await this.read(request, signal)
    return this.operations.apply({ apiVersion: 1, target: request.target, expectedRevision: request.expectedRevision, operationId: request.operationId, operations: [{ name: "replaceDocumentState", args: { state: definition.state } }] }, actor, signal)
  }
  async publish(request: Parameters<TemplateServicePort["publish"]>[0], _actor: OperationActor, signal?: AbortSignal) {
    const response = await this.auth.request(request.profile, "/api/templates/marketplace", savedSchema, { method: "POST", body: { sourceTemplateId: request.templateId, operationId: request.operationId, expectedSourceRevision: request.expectedRevision }, signal })
    return this.summary(response.template, "marketplace")
  }
  async upvote(request: Parameters<TemplateServicePort["upvote"]>[0], _actor: OperationActor, signal?: AbortSignal) {
    const result = await this.auth.request(request.profile, `/api/templates/marketplace/${encodeURIComponent(request.templateId)}/upvote`, z.object({ upvoted: z.boolean(), operationId: z.string(), replayed: z.boolean() }), { method: "POST", body: { operationId: request.operationId }, signal })
    return { templateId: request.templateId, upvoted: result.upvoted }
  }
}
