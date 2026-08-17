import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { getRunner } from "../src/lib/code-runners.ts"

export { slugifyFileName as sanitizeFileName } from "../src/lib/code-runners.ts"

export interface FormatRunCommandResult {
  filePath: string
  command: string
}

export function shellEscape(arg: string): string {
  let out = "'"
  for (const ch of arg) {
    out += ch === "'" ? "'\\''" : ch
  }
  out += "'"
  return out
}

function formatTemplate(
  tmpl: string,
  file: string,
  name: string,
  args: string,
): string {
  const escapedArgs = args.trim() === "" ? "" : ` ${shellEscape(args.trim())}`
  return tmpl
    .replaceAll("{file}", shellEscape(file))
    .replaceAll("{name}", shellEscape(name))
    .replaceAll("{out}", shellEscape(name))
    .replace(/\s*\{args\}\s*$/, escapedArgs)
}

/**
 * Writes the code to `<blockDir>/<fileName><ext>` and builds the command that
 * runs it. The command uses relative paths only — it is executed with
 * `<blockDir>` as the working directory — so the string shown to users stays
 * short and readable.
 */
export function formatRunCommand(
  language: string,
  code: string,
  args: string,
  blockDir: string,
  fileName = "source",
): FormatRunCommandResult {
  const runner = getRunner(language)
  if (!runner) {
    throw new Error(`Unsupported language: ${language}`)
  }

  mkdirSync(blockDir, { recursive: true })
  const filePath = path.join(blockDir, `${fileName}${runner.extension}`)
  writeFileSync(filePath, code, "utf8")

  const file = `${fileName}${runner.extension}`
  const name = runner.compile ? `./${fileName}` : fileName
  const runCmd = formatTemplate(runner.command, file, name, args)
  const fullCmd = runner.compile
    ? `${formatTemplate(runner.compile.command, file, name, args)} && ${runCmd}`
    : runCmd

  return { filePath, command: fullCmd }
}
