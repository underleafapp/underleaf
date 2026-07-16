import { execSync } from "node:child_process"
import { mkdtempSync, writeFileSync, copyFileSync, rmSync, existsSync, mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { renderTemplate } from "../templates/render.js"

const OUTPUT_DIR = join(process.cwd(), "output")
if (!existsSync(OUTPUT_DIR)) mkdirSync(OUTPUT_DIR, { recursive: true })

export async function compileLatex(
  id: string,
  title: string,
  templateName: string,
  blocks: any[],
  pdfOptions?: any
): Promise<{ success: boolean; pdfPath?: string; error?: string }> {
  const tmpDir = mkdtempSync(join(tmpdir(), `talex-${id}-`))

  try {
    const latex = renderTemplate(templateName, title, blocks, pdfOptions)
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
    let log = ""
    try {
      const logPath = join(tmpDir, "main.log")
      if (existsSync(logPath)) {
        log = readFileSync(logPath, "utf-8").slice(-2000)
      }
    } catch {}
    const texPath2 = join(tmpDir, "main.tex")
    if (existsSync(texPath2)) {
      const debugTex = join(OUTPUT_DIR, `${id}-debug.tex`)
      copyFileSync(texPath2, debugTex)
    }
    const msg = err.stderr?.toString() || err.message || "unknown error"
    return { success: false, error: log ? `${msg}\n\nLaTeX log (last 2000 chars):\n${log}` : msg }
  } finally {
    rmSync(tmpDir, { recursive: true, force: true })
  }
}

export function getPdfPath(id: string): string | null {
  const p = join(OUTPUT_DIR, `${id}.pdf`)
  return existsSync(p) ? p : null
}
