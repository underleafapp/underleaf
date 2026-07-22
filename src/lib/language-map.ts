export const EXTENSION_TO_LANGUAGE: Record<string, string> = {
  py: "python",
  js: "javascript",
  ts: "typescript",
  java: "java",
  cpp: "cpp",
  c: "c",
  cs: "csharp",
  go: "go",
  rs: "rust",
  sh: "bash",
  sql: "sql",
  html: "html",
  htm: "html",
  css: "css",
  json: "json",
  yaml: "yaml",
  yml: "yaml",
  md: "markdown",
}

export const CODE_EXTENSIONS = new Set(Object.keys(EXTENSION_TO_LANGUAGE))

export function getLanguageFromExtension(filename: string): string | null {
  const ext = filename.split(".").pop()?.toLowerCase()
  if (!ext) return null
  return EXTENSION_TO_LANGUAGE[ext] ?? null
}

export function isCodeFile(file: File): boolean {
  const ext = file.name.split(".").pop()?.toLowerCase()
  return ext ? CODE_EXTENSIONS.has(ext) : false
}
