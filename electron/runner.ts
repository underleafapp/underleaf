import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { getRunner } from "../src/lib/code-runners.ts"

export interface FormatRunCommandResult {
  filePath: string
  command: string
}

export function sanitizeFileName(id: string): string {
  const cleaned = id.replace(/[^a-zA-Z0-9._-]/g, "_")
  return cleaned === "" ? "block" : cleaned
}

export function shellEscape(arg: string): string {
  let out = "'"
  for (const ch of arg) {
    out += ch === "'" ? "'\\''" : ch
  }
  out += "'"
  return out
}

export function shWrap(cmd: string): string {
  let out = 'sh -c "'
  for (const ch of cmd) {
    switch (ch) {
      case '"':
        out += '\\"'
        break
      case "$":
        out += "\\$"
        break
      case "\\":
        out += "\\\\"
        break
      case "`":
        out += "\\`"
        break
      default:
        out += ch
    }
  }
  out += '"'
  return out
}

function formatTemplate(
  tmpl: string,
  file: string,
  name: string,
  dir: string,
  args: string,
): string {
  const escapedArgs = args.trim() === "" ? "" : shellEscape(args.trim())
  return tmpl
    .replaceAll("{file}", shellEscape(file))
    .replaceAll("{name}", shellEscape(name))
    .replaceAll("{out}", shellEscape(name))
    .replaceAll("{dir}", shellEscape(dir))
    .replaceAll("{args}", escapedArgs)
}

export function formatRunCommand(
  language: string,
  code: string,
  args: string,
  blockDir: string,
): FormatRunCommandResult {
  const runner = getRunner(language)
  if (!runner) {
    throw new Error(`Unsupported language: ${language}`)
  }

  mkdirSync(blockDir, { recursive: true })
  const filePath = path.join(blockDir, `source${runner.extension}`)
  writeFileSync(filePath, code, "utf8")

  const name = path.join(blockDir, "source")
  const runCmd = formatTemplate(runner.command, filePath, name, blockDir, args)
  const fullCmd = runner.compile
    ? `${formatTemplate(runner.compile.command, filePath, name, blockDir, args)} && ${runCmd}`
    : runCmd

  return { filePath, command: fullCmd }
}

export function formatPtyLine(command: string): string {
  return `${shWrap(command)}\n`
}
