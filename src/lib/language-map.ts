import { CODE_EXTENSIONS } from "@underleaf/document-export/language-map"

export { CODE_EXTENSIONS, EXTENSION_TO_LANGUAGE, getLanguageFromExtension } from "@underleaf/document-export/language-map"

export function isCodeFile(file: File): boolean {
  const extension = file.name.split(".").pop()?.toLowerCase()
  return extension ? CODE_EXTENSIONS.has(extension) : false
}
