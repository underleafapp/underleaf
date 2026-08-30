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

/**
 * Parse the command-line-shaped argument field without invoking a shell
 * parser.  The resulting values are escaped independently below, so shell
 * metacharacters remain data while quoted values can contain whitespace.
 */
export function splitCommandArgs(input: string): string[] {
  const args: string[] = []
  let current = ""
  let quote: "single" | "double" | null = null
  let started = false

  const push = () => {
    if (!started) return
    args.push(current)
    current = ""
    started = false
  }

  for (let index = 0; index < input.length; index++) {
    const ch = input[index]
    if (quote === "single") {
      if (ch === "'") quote = null
      else current += ch
      started = true
      continue
    }
    if (quote === "double") {
      if (ch === '"') {
        quote = null
      } else if (ch === "\\") {
        const next = input[++index]
        if (next === undefined) throw new Error("Unterminated escape in command arguments")
        current += next
      } else {
        current += ch
      }
      started = true
      continue
    }

    if (/\s/.test(ch)) {
      push()
    } else if (ch === "'") {
      quote = "single"
      started = true
    } else if (ch === '"') {
      quote = "double"
      started = true
    } else if (ch === "\\") {
      const next = input[++index]
      if (next === undefined) throw new Error("Unterminated escape in command arguments")
      current += next
      started = true
    } else {
      current += ch
      started = true
    }
  }

  if (quote) throw new Error("Unterminated quote in command arguments")
  push()
  return args
}

function formatTemplate(
  tmpl: string,
  file: string,
  name: string,
  args: string,
): string {
  const escapedArgs = splitCommandArgs(args).map(shellEscape).join(" ")
  const argsSuffix = escapedArgs === "" ? "" : ` ${escapedArgs}`
  return tmpl
    .replaceAll("{file}", shellEscape(file))
    .replaceAll("{name}", shellEscape(name))
    .replaceAll("{out}", shellEscape(name))
    .replace(/\s*\{args\}\s*$/, argsSuffix)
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
