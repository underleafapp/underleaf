import type { IncomingMessage, ServerResponse } from "node:http"
import { z } from "zod"
import { STYLE_VALUES_SCHEMA } from "@underleaf/document-core/style"
import { RuntimeError } from "../errors"
export { localStyleStore } from "../styles/catalog"
import { type LocalStyleStore, STYLE_DESCRIPTION_SCHEMA, STYLE_NAME_SCHEMA, styleFileSchema, viewOf } from "../styles/local-store"

const MAX_REQUEST_BYTES = 64 * 1024
const STYLE_PATH = /^\/api\/local\/styles(?:\/([a-zA-Z0-9][a-zA-Z0-9_-]{0,63}|default|import))?$/

const createSchema = z.object({ name: STYLE_NAME_SCHEMA, description: STYLE_DESCRIPTION_SCHEMA.optional(), values: STYLE_VALUES_SCHEMA }).strict()
const updateSchema = z.object({ name: STYLE_NAME_SCHEMA.optional(), description: STYLE_DESCRIPTION_SCHEMA.optional(), values: STYLE_VALUES_SCHEMA.optional() }).strict()
const defaultSchema = z.object({ styleId: z.string().regex(/^(builtin|user):[a-zA-Z0-9_-]{1,64}$/).nullable() }).strict()

function json(response: ServerResponse, status: number, value: unknown): void {
  const body = JSON.stringify(value)
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Content-Length": Buffer.byteLength(body) })
  response.end(body)
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    size += (chunk as Buffer).byteLength
    if (size > MAX_REQUEST_BYTES) return undefined
    chunks.push(chunk as Buffer)
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")) } catch { return undefined }
}

/**
 * The person's saved styles, kept in the config folder so every document
 * folder sees the same library:
 * - `GET /api/local/styles` lists them with the default style for new documents;
 * - `POST /api/local/styles` (`{ name, description?, values }`) saves one;
 * - `PUT /api/local/styles/:id` renames it or replaces its values; `DELETE` removes it;
 * - `PUT /api/local/styles/default` (`{ styleId }`) sets the style new documents start in;
 * - `POST /api/local/styles/import` adds a style from a `.underleaf-style` file's JSON.
 * Writes come only from pages this server served.
 */
export async function handleLocalStyles(request: IncomingMessage, response: ServerResponse, url: URL, context: { sameOrigin: boolean; store: LocalStyleStore }): Promise<boolean> {
  const match = STYLE_PATH.exec(url.pathname)
  if (!match) return false
  const method = request.method ?? "GET"
  const target = match[1]
  const { store } = context
  if (method !== "GET" && !context.sameOrigin) { json(response, 403, { error: "Forbidden" }); return true }
  try {
    if (!target && method === "GET") {
      const [styles, settings] = await Promise.all([store.list(), store.settings()])
      json(response, 200, { styles: await Promise.all(styles.map(viewOf)), defaultStyleId: settings.defaultStyleId ?? null })
      return true
    }
    const body = method === "GET" || method === "DELETE" ? undefined : await readJson(request)
    if (!target && method === "POST") {
      const input = createSchema.safeParse(body)
      if (!input.success) { json(response, 400, { error: "Give the style a name and valid values." }); return true }
      json(response, 201, { style: await viewOf(await store.create(input.data)) })
      return true
    }
    if (target === "import" && method === "POST") {
      const file = styleFileSchema.safeParse(body)
      if (!file.success) { json(response, 400, { error: "That isn't an Underleaf style file." }); return true }
      json(response, 201, { style: await viewOf(await store.create(file.data)) })
      return true
    }
    if (target === "default" && method === "PUT") {
      const input = defaultSchema.safeParse(body)
      if (!input.success) { json(response, 400, { error: "Choose a style." }); return true }
      await store.setDefault(input.data.styleId ?? undefined)
      json(response, 200, { defaultStyleId: input.data.styleId })
      return true
    }
    if (target && target !== "default" && target !== "import") {
      if (method === "PUT") {
        const input = updateSchema.safeParse(body)
        if (!input.success) { json(response, 400, { error: "Invalid style." }); return true }
        json(response, 200, { style: await viewOf(await store.update(target, input.data)) })
        return true
      }
      if (method === "DELETE") {
        json(response, (await store.delete(target)) ? 200 : 404, { deleted: true })
        return true
      }
    }
    json(response, 405, { error: "Method not allowed" })
  } catch (error) {
    const status = error instanceof RuntimeError && error.code === "TARGET_NOT_FOUND" ? 404 : error instanceof RuntimeError && error.code === "INVALID_INPUT" ? 400 : 500
    json(response, status, { error: error instanceof RuntimeError ? error.message : "Styles could not be saved." })
  }
  return true
}
