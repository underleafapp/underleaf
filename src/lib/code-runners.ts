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
