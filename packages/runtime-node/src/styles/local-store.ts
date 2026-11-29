import path from "node:path"
import { randomUUID } from "node:crypto"
import { readdir, rm } from "node:fs/promises"
import { z } from "zod"
import { STYLE_VALUES_SCHEMA, styleRevision, type StyleDefinition, type StyleValues } from "@underleaf/document-core/style"
import { readBoundedFile, writeAtomicFile } from "../files/io"
import { hasErrorCode, RuntimeError } from "../errors"

export const STYLE_NAME_SCHEMA = z.string().trim().min(1).max(80)
export const STYLE_DESCRIPTION_SCHEMA = z.string().trim().max(240)

export const savedStyleSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/),
  name: STYLE_NAME_SCHEMA,
  description: STYLE_DESCRIPTION_SCHEMA.default(""),
  values: STYLE_VALUES_SCHEMA,
  updatedAt: z.number().int().nonnegative(),
}).strict()
export type SavedStyle = z.infer<typeof savedStyleSchema>

/** A saved style as the editor and agents see it: with its gallery id and revision. */
export interface SavedStyleView extends StyleDefinition {
  revision: string
  updatedAt: number
}

/** A style file shared between people (`.underleaf-style`): the style without this computer's id. */
export const styleFileSchema = z.object({
  underleafStyle: z.literal(1),
  name: STYLE_NAME_SCHEMA,
  description: STYLE_DESCRIPTION_SCHEMA.default(""),
  values: STYLE_VALUES_SCHEMA,
}).strict()
export type StyleFile = z.infer<typeof styleFileSchema>

const SETTINGS_FILE = "settings.json"
const settingsSchema = z.object({ defaultStyleId: z.string().max(200).optional() }).strip()
const MAX_STYLES = 200
const encode = (value: unknown) => new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`)

export async function viewOf(style: SavedStyle): Promise<SavedStyleView> {
  return {
    id: `user:${style.id}`,
    name: style.name,
    description: style.description,
    builtIn: false,
    values: style.values,
    revision: await styleRevision(style.name, style.values),
    updatedAt: style.updatedAt,
  }
}

/** The person's own styles: one JSON file each under `<config>/styles/`, plus which style new documents start in. */
export class LocalStyleStore {
  constructor(private readonly directory: string) {}

  private file(id: string) {
    savedStyleSchema.shape.id.parse(id)
    return path.join(this.directory, `${id}.json`)
  }

  async list(): Promise<SavedStyle[]> {
    let names: string[]
    try { names = (await readdir(this.directory)).filter((name) => name.endsWith(".json") && name !== SETTINGS_FILE) }
    catch (error) { if (hasErrorCode(error, "ENOENT")) return []; throw new RuntimeError("STORAGE_UNAVAILABLE", "Saved styles could not be listed.", { cause: error }) }
    const styles = await Promise.all(names.slice(0, MAX_STYLES).map((name) => this.get(name.slice(0, -5)).catch(() => undefined)))
    return styles.filter((style): style is SavedStyle => style !== undefined).sort((a, b) => a.name.localeCompare(b.name))
  }

  async get(id: string): Promise<SavedStyle | undefined> {
    try { return savedStyleSchema.parse(JSON.parse(new TextDecoder().decode(await readBoundedFile(this.file(id), 256 * 1024)))) }
    catch (error) {
      if (hasErrorCode(error, "ENOENT")) return undefined
      throw new RuntimeError("STORAGE_UNAVAILABLE", `Saved style '${id}' could not be read.`, { cause: error })
    }
  }

  async create(input: { name: string; description?: string; values: StyleValues }): Promise<SavedStyle> {
    if ((await this.list()).length >= MAX_STYLES) throw new RuntimeError("INVALID_INPUT", `You can keep up to ${MAX_STYLES} styles. Delete one first.`)
    const style = savedStyleSchema.parse({ id: randomUUID(), name: input.name, description: input.description ?? "", values: input.values, updatedAt: Date.now() })
    await writeAtomicFile(this.file(style.id), encode(style), { overwrite: false })
    return style
  }

  async update(id: string, changes: { name?: string; description?: string; values?: StyleValues }): Promise<SavedStyle> {
    const existing = await this.get(id)
    if (!existing) throw new RuntimeError("TARGET_NOT_FOUND", "That style no longer exists.")
    const style = savedStyleSchema.parse({ ...existing, ...changes, updatedAt: Date.now() })
    await writeAtomicFile(this.file(id), encode(style), { overwrite: true })
    return style
  }

  async delete(id: string): Promise<boolean> {
    if (!await this.get(id)) return false
    await rm(this.file(id), { force: true })
    const settings = await this.settings()
    if (settings.defaultStyleId === `user:${id}`) await this.setDefault(undefined)
    return true
  }

  async settings(): Promise<z.infer<typeof settingsSchema>> {
    try { return settingsSchema.parse(JSON.parse(new TextDecoder().decode(await readBoundedFile(path.join(this.directory, SETTINGS_FILE), 16 * 1024)))) }
    catch { return {} }
  }

  /** The style new documents start in: `builtin:<id>` or `user:<id>`; undefined for Classic. */
  async setDefault(styleId: string | undefined): Promise<void> {
    await writeAtomicFile(path.join(this.directory, SETTINGS_FILE), encode(styleId ? { defaultStyleId: styleId } : {}), { overwrite: true })
  }
}
