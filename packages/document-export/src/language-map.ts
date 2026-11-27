/** Canonical code-language labels used by importers and the document model. */
export const EXTENSION_TO_LANGUAGE: Readonly<Record<string, string>> = Object.freeze({
  py: "python", js: "javascript", jsx: "javascript", ts: "typescript", tsx: "typescript",
  java: "java", cpp: "cpp", cc: "cpp", cxx: "cpp", hpp: "cpp", h: "c", c: "c", cs: "csharp",
  go: "go", rs: "rust", sh: "bash", bash: "bash", rb: "ruby", php: "php", swift: "swift",
  kt: "kotlin", scala: "scala", sql: "sql", r: "r", html: "html", htm: "html", css: "css",
  json: "json", yaml: "yaml", yml: "yaml", md: "markdown", toml: "toml", xml: "xml",
  svelte: "svelte", vue: "vue", astro: "astro",
})

export const CODE_EXTENSIONS: ReadonlySet<string> = new Set(Object.keys(EXTENSION_TO_LANGUAGE))

export function getLanguageFromExtension(filename: string): string | null {
  const extension = filename.split(".").pop()?.toLowerCase()
  return extension ? EXTENSION_TO_LANGUAGE[extension] ?? null : null
}
