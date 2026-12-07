// Builds the template marketplace catalog the app downloads from the website:
//   bun scripts/build-template-catalog.ts          writes public/templates/catalog.json
//   bun scripts/build-template-catalog.ts --check  fails if that file is out of date
//
// Each template is a folder in templates/marketplace/<id>/ holding
//   template.json  id, name, description, category, author, credits, publishing
//   template.md    the body, in Underleaf Markdown
//   any image the publishing settings name by file (the cover logo), inlined as a data URL,
//   because documents print without network access.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { extname, join } from "node:path"

const ROOT = new URL("..", import.meta.url).pathname
const SOURCE = join(ROOT, "templates/marketplace")
const OUTPUT = join(ROOT, "public/templates/catalog.json")
const MAX_IMAGE_BYTES = 1024 * 1024
const IMAGE_TYPES: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml" }
const REQUIRED = ["id", "name", "description", "category"] as const

type Template = { id: string; name: string; description: string; category: string; author?: string; credits?: string; publishing?: Record<string, unknown>; markdown: string }

function inline(folder: string, file: string): string {
  const path = join(folder, file)
  const type = IMAGE_TYPES[extname(file).toLowerCase()]
  if (!type) throw new Error(`${path}: images must be PNG, JPEG, WebP or SVG`)
  if (!existsSync(path)) throw new Error(`${path} does not exist`)
  if (statSync(path).size > MAX_IMAGE_BYTES) throw new Error(`${path} is over 1 MB; shrink it`)
  return `data:${type};base64,${readFileSync(path).toString("base64")}`
}

export function buildCatalog(): { version: 1; templates: Template[] } {
  const ids = readdirSync(SOURCE).filter((name) => statSync(join(SOURCE, name)).isDirectory()).sort()
  const templates = ids.map((id): Template => {
    const folder = join(SOURCE, id)
    const meta = JSON.parse(readFileSync(join(folder, "template.json"), "utf8")) as Omit<Template, "markdown">
    for (const key of REQUIRED) if (typeof meta[key] !== "string" || !meta[key]) throw new Error(`${folder}/template.json needs a "${key}"`)
    if (meta.id !== id) throw new Error(`${folder}: id "${meta.id}" must match the folder name`)
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) throw new Error(`${folder}: ids are lowercase words joined by hyphens`)
    const publishing = structuredClone(meta.publishing ?? {})
    const cover = publishing.coverPage as Record<string, unknown> | undefined
    if (cover && typeof cover.logo === "string" && !cover.logo.startsWith("data:")) cover.logo = inline(folder, cover.logo)
    const markdown = readFileSync(join(folder, "template.md"), "utf8")
    return { ...meta, publishing, markdown }
  })
  return { version: 1, templates }
}

if ((import.meta as { main?: boolean }).main) {
  const text = `${JSON.stringify(buildCatalog(), null, 2)}\n`
  if (process.argv.includes("--check")) {
    const current = existsSync(OUTPUT) ? readFileSync(OUTPUT, "utf8") : ""
    if (current !== text) {
      console.error("public/templates/catalog.json is out of date: run bun scripts/build-template-catalog.ts")
      process.exit(1)
    }
    console.log("Template catalog is up to date.")
  } else {
    writeFileSync(OUTPUT, text)
    console.log(`${JSON.parse(text).templates.length} marketplace templates`)
  }
}
