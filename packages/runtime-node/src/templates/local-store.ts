import path from "node:path"
import { readdir, rm } from "node:fs/promises"
import { z } from "zod"
import { CONTENT_SCHEMA, PUBLISHING_SCHEMA, VARIABLE_SCHEMA } from "@underleaf/document-core/schema"
import { templateRevision } from "@underleaf/document-core/templates"
import { readBoundedFile, writeAtomicFile } from "../files/io"
import { hasErrorCode, RuntimeError } from "../errors"

/** The reserved profile name for templates kept on this computer. It is never a cloud connection. */
export const LOCAL_TEMPLATE_PROFILE = "local"

export const localTemplateSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/),
  name: z.string().min(1).max(200),
  description: z.string().max(2000).default(""),
  content: CONTENT_SCHEMA,
  pdfDefaults: PUBLISHING_SCHEMA.default({}),
  variables: z.array(VARIABLE_SCHEMA).default([]),
  updatedAt: z.number().int().nonnegative(),
  /** Hash of the save request that wrote this version, for operation replay. */
  requestHash: z.string().optional(),
}).strict()
export type LocalTemplate = z.infer<typeof localTemplateSchema>

const encode = (value: unknown) => new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`)

/** Personal templates for the local product: one JSON file each under `<state>/templates/`. */
export class LocalTemplateStore {
  constructor(private readonly directory: string) {}
  private file(id: string) {
    localTemplateSchema.shape.id.parse(id)
    return path.join(this.directory, `${id}.json`)
  }

  async list(): Promise<LocalTemplate[]> {
    let names: string[]
    try { names = (await readdir(this.directory)).filter((name) => name.endsWith(".json")) }
    catch (error) { if (hasErrorCode(error, "ENOENT")) return []; throw new RuntimeError("STORAGE_UNAVAILABLE", "Local templates could not be listed.", { cause: error }) }
    const templates = await Promise.all(names.slice(0, 500).map((name) => this.get(name.slice(0, -5)).catch(() => undefined)))
    return templates.filter((template): template is LocalTemplate => template !== undefined)
  }

  async get(id: string): Promise<LocalTemplate | undefined> {
    try { return localTemplateSchema.parse(JSON.parse(new TextDecoder().decode(await readBoundedFile(this.file(id), 10 * 1024 * 1024)))) }
    catch (error) {
      if (hasErrorCode(error, "ENOENT")) return undefined
      throw new RuntimeError("STORAGE_UNAVAILABLE", `Local template '${id}' could not be read.`, { cause: error })
    }
  }

  async save(template: LocalTemplate, expectedRevision?: string): Promise<LocalTemplate> {
    const existing = await this.get(template.id)
    if (existing?.requestHash && existing.requestHash === template.requestHash) return existing
    if (existing && expectedRevision === undefined) throw new RuntimeError("CONFLICT", "A local template with this ID exists. Pass its revision to replace it.")
    if (existing && expectedRevision !== await templateRevision(existing)) throw new RuntimeError("STALE_REVISION", "The local template changed. Read it again before saving.")
    if (!existing && expectedRevision !== undefined) throw new RuntimeError("TARGET_NOT_FOUND", "The local template does not exist.")
    const parsed = localTemplateSchema.parse(template)
    await writeAtomicFile(this.file(parsed.id), encode(parsed), { overwrite: true })
    return parsed
  }

  async delete(id: string, expectedRevision: string): Promise<boolean> {
    const existing = await this.get(id)
    if (!existing) return false
    if (expectedRevision !== await templateRevision(existing)) throw new RuntimeError("STALE_REVISION", "The local template changed. Read it again before deleting it.")
    await rm(this.file(id), { force: true })
    return true
  }
}
