import { execSync } from "node:child_process"
import { mkdtempSync, writeFileSync, copyFileSync, rmSync, existsSync, mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { renderTemplate } from "../templates/render.js"

const OUTPUT_DIR = join(process.cwd(), "output")
if (!existsSync(OUTPUT_DIR)) mkdirSync(OUTPUT_DIR, { recursive: true })

export async function compileTypst(
  id: string,
  title: string,
  templateName: string,
  blocks: any[],
  pdfOptions?: any
): Promise<{ success: boolean; pdfPath?: string; error?: string }> {
  const tmpDir = mkdtempSync(join(tmpdir(), `talex-${id}-`))

  try {
    const typst = renderTemplate(templateName, title, blocks, pdfOptions)
    const typPath = join(tmpDir, "main.typ")
    writeFileSync(typPath, typst, "utf-8")

    const opts = {
      cwd: tmpDir,
      timeout: 30000,
      stdio: "pipe" as const,
      encoding: "utf-8" as const,
    }

    execSync("typst compile main.typ", opts)

    const pdfPath = join(tmpDir, "main.pdf")
    const outPath = join(OUTPUT_DIR, `${id}.pdf`)
    copyFileSync(pdfPath, outPath)

    return { success: true, pdfPath: outPath }
  } catch (err: any) {
    let log = ""
    try {
      const logPath = join(tmpDir, "main.typ")
      if (existsSync(logPath)) {
        const content = readFileSync(logPath, "utf-8")
        log = content.slice(-2000)
      }
    } catch {}
    const typPath2 = join(tmpDir, "main.typ")
    if (existsSync(typPath2)) {
      const debugTyp = join(OUTPUT_DIR, `${id}-debug.typ`)
      copyFileSync(typPath2, debugTyp)
    }
    const msg = err.stderr?.toString() || err.message || "unknown error"
    return { success: false, error: log ? `${msg}\n\nTypst source (last 2000 chars):\n${log}` : msg }
  } finally {
    rmSync(tmpDir, { recursive: true, force: true })
  }
}

export function getPdfPath(id: string): string | null {
  const p = join(OUTPUT_DIR, `${id}.pdf`)
  return existsSync(p) ? p : null
}
