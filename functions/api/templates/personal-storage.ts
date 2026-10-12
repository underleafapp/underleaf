import { CONTENT_SCHEMA, VARIABLE_SCHEMA } from "@underleaf/document-core/schema"
import { z } from "zod"
import { MAX_TEMPLATES } from "../utils/limits"

export const PERSONAL_TEMPLATE_SCHEMA = z.object({
  id: z.string().trim().min(1).max(128),
  name: z.string().trim().min(1).max(200),
  description: z.string().max(2_000).optional(),
  content: CONTENT_SCHEMA,
  pdfDefaults: z.record(z.string(), z.unknown()).optional(),
  variables: z.array(VARIABLE_SCHEMA).max(1000).optional(),
  styleDefaults: z.record(z.string(), z.unknown()).optional(),
  preamble: z.string().max(32_000).optional(),
  updatedAt: z.number().int().nonnegative().optional(),
}).passthrough()

export type PersonalTemplate = z.infer<typeof PERSONAL_TEMPLATE_SCHEMA>

interface TemplateRow {
  id: string
  data_json: string
}

function parseLegacyTemplates(value: unknown): PersonalTemplate[] {
  if (!Array.isArray(value)) return []
  const templates: PersonalTemplate[] = []
  for (const candidate of value.slice(0, MAX_TEMPLATES)) {
    const parsed = PERSONAL_TEMPLATE_SCHEMA.safeParse(candidate)
    if (parsed.success && !templates.some((template) => template.id === parsed.data.id)) {
      templates.push(parsed.data)
    }
  }
  return templates
}

/** Move the old KV list once, atomically claiming and importing it in D1. */
export async function ensurePersonalTemplateMigration(
  db: D1Database,
  sessions: KVNamespace,
  userId: string,
): Promise<void> {
  const marker = await db.prepare("SELECT user_id FROM personal_template_migrations WHERE user_id = ?")
    .bind(userId).first<{ user_id: string }>()
  if (marker) return

  const legacy = await sessions.get(`templates:${userId}`, "json")
  const templates = parseLegacyTemplates(legacy)
  const token = crypto.randomUUID()
  const now = Date.now()
  const statements = [
    db.prepare(`INSERT OR IGNORE INTO personal_template_migrations (user_id, migration_token, migrated_at)
      VALUES (?, ?, ?)`)
      .bind(userId, token, now),
    ...templates.map((template) => db.prepare(`INSERT OR IGNORE INTO personal_templates (user_id, id, data_json, updated_at)
      SELECT ?, ?, ?, ? WHERE EXISTS (
        SELECT 1 FROM personal_template_migrations WHERE user_id = ? AND migration_token = ?
      )`).bind(
      userId,
      template.id,
      JSON.stringify(template),
      template.updatedAt ?? now,
      userId,
      token,
    )),
  ]
  await db.batch(statements)
}

export async function listPersonalTemplates(db: D1Database, userId: string): Promise<PersonalTemplate[]> {
  const rows = await db.prepare(
    "SELECT id, data_json FROM personal_templates WHERE user_id = ? ORDER BY updated_at DESC, id ASC LIMIT ?",
  ).bind(userId, MAX_TEMPLATES).all<TemplateRow>()
  return (rows.results ?? []).map((row) => {
    let raw: unknown
    try {
      raw = JSON.parse(row.data_json)
    } catch {
      throw new Error("Stored personal template is not valid JSON")
    }
    const parsed = PERSONAL_TEMPLATE_SCHEMA.safeParse(raw)
    if (!parsed.success || parsed.data.id !== row.id) throw new Error("Stored personal template failed validation")
    return parsed.data
  })
}
