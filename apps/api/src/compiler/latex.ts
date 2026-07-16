import { execSync } from "node:child_process"
import { mkdtempSync, writeFileSync, copyFileSync, rmSync, existsSync, mkdirSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { renderTemplate } from "../templates/render.js"

const OUTPUT_DIR = join(process.cwd(), "output")
if (!existsSync(OUTPUT_DIR)) mkdirSync(OUTPUT_DIR, { recursive: true })

export async function compileLatex(
  id: string,
  title: string,
  templateName: string,
  blocks: any[]
): Promise<{ success: boolean; pdfPath?: string; error?: string }> {
  const tmpDir = mkdtempSync(join(tmpdir(), `talex-${id}-`))

  try {
    const latex = renderTemplate(templateName, title, blocks)
    const texPath = join(tmpDir, "main.tex")
    writeFileSync(texPath, latex, "utf-8")

    const opts = {
      cwd: tmpDir,
      timeout: 30000,
      stdio: "pipe" as const,
      encoding: "utf-8" as const,
      env: { ...process.env, PATH: process.env.PATH || "" },
    }

    const out1 = execSync("xelatex -interaction=nonstopmode -halt-on-error main.tex", opts)
    const out2 = execSync("xelatex -interaction=nonstopmode -halt-on-error main.tex", opts)

    const pdfPath = join(tmpDir, "main.pdf")
    const outPath = join(OUTPUT_DIR, `${id}.pdf`)
    copyFileSync(pdfPath, outPath)

    return { success: true, pdfPath: outPath }
  } catch (err: any) {
    const stderr = err.stderr || err.message || "unknown error"
    return { success: false, error: stderr }
  } finally {
    rmSync(tmpDir, { recursive: true, force: true })
  }
}

export function getPdfPath(id: string): string | null {
  const p = join(OUTPUT_DIR, `${id}.pdf`)
  return existsSync(p) ? p : null
}
