export interface RunnerConfig {
  command: string
  extension: string
  compile?: { out: string; command: string }
}

export const LANGUAGE_RUNNERS: Record<string, RunnerConfig | null> = {
  python:      { command: "python3 {file} {args}",   extension: ".py" },
  javascript:  { command: "node {file} {args}",       extension: ".js" },
  typescript:  { command: "npx tsx {file} {args}",    extension: ".ts" },
  // Java 11+: java {file} compiles + runs a single source file
  java:        { command: "java {file} {args}",       extension: ".java" },
  cpp:         { command: "{name} {args}",            extension: ".cpp", compile: { out: "{name}", command: "g++ -o {out} {file}" } },
  c:           { command: "{name} {args}",            extension: ".c",   compile: { out: "{name}", command: "gcc -o {out} {file}" } },
  go:          { command: "go run {file} {args}",     extension: ".go" },
  rust:        { command: "{name} {args}",            extension: ".rs",  compile: { out: "{name}", command: "rustc -o {out} {file}" } },
  bash:        { command: "bash {file} {args}",       extension: ".sh" },
  csharp:      { command: "dotnet script {file} {args}", extension: ".csx" },
  sql:         { command: "sqlite3 {file} {args}",    extension: ".sql" },
  html:        { command: "open {file}",              extension: ".html" },
  css:         null,
  json:        null,
  yaml:        null,
  markdown:    null,
}

export function getRunner(language: string): RunnerConfig | null {
  return LANGUAGE_RUNNERS[language] ?? null
}

/**
 * Sanitizes a user-controlled name (draft title, block name, block id) into a
 * safe file/directory segment. Used on both sides: the main process for real
 * run workspaces and the renderer for command previews.
 */
export function slugifyFileName(id: string): string {
  const cleaned = id.replace(/[^a-zA-Z0-9._-]/g, "_")
  if (cleaned === "" || cleaned === "." || cleaned === "..") return "block"
  return cleaned
}

/**
 * Builds a short, human-readable preview of the command that will run for a
 * block, e.g. `python3 results.py` or `g++ -o ./results ./results.cpp && ./results`.
 * Returns null for languages without a runner.
 */
export function previewCommand(language: string, fileName: string): string | null {
  const runner = getRunner(language)
  if (!runner) return null
  const file = `${fileName}${runner.extension}`
  const name = runner.compile ? `./${fileName}` : fileName
  const substitute = (cmd: string) =>
    cmd
      .replaceAll("{file}", file)
      .replaceAll("{name}", name)
      .replaceAll("{out}", name)
      .replace(/\s*\{args\}\s*$/, "")
  const run = substitute(runner.command)
  return runner.compile ? `${substitute(runner.compile.command)} && ${run}` : run
}
