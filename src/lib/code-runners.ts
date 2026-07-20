export interface RunnerConfig {
  command: string
  extension: string
  compile?: { out: string; command: string }
}

export const LANGUAGE_RUNNERS: Record<string, RunnerConfig | null> = {
  python:      { command: "python3", extension: ".py" },
  javascript:  { command: "node",    extension: ".js" },
  typescript:  { command: "npx tsx", extension: ".ts" },
  java:        { command: "java",    extension: ".java" },
  cpp:         { command: "",        extension: ".cpp", compile: { out: "{name}", command: "g++ -o {out} {file}" } },
  c:           { command: "",        extension: ".c",   compile: { out: "{name}", command: "gcc -o {out} {file}" } },
  go:          { command: "go run",  extension: ".go" },
  rust:        { command: "",        extension: ".rs",  compile: { out: "{name}", command: "rustc -o {out} {file}" } },
  bash:        { command: "bash",    extension: ".sh" },
  csharp:      { command: "dotnet script", extension: ".csx" },
  sql:         { command: "sqlite3", extension: ".sql" },
  html:        { command: "open",    extension: ".html" },
  css:         null,
  json:        null,
  yaml:        null,
  markdown:    null,
}

export function getRunner(language: string): RunnerConfig | null {
  return LANGUAGE_RUNNERS[language] ?? null
}
