// Writes docs/underleaf-cli-guide.md from the `underleaf guide` topics.
import { writeFile } from "node:fs/promises"
import path from "node:path"
import { guideMarkdown } from "../packages/cli/src/guide"

const target = path.join(import.meta.dirname, "..", "docs", "underleaf-cli-guide.md")
await writeFile(target, guideMarkdown())
console.log(`Wrote ${path.relative(process.cwd(), target)}`)
