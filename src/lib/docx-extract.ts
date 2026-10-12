import { logger } from "@/lib/client-logger"
import { extractDocx as extractDocxShared, DOCX_MIME } from "@underleaf/document-export/docx-import"
import type { DocxExtractionOptions, DocxImportResult } from "@underleaf/document-export/docx-import"

export { DOCX_MIME }
export type { DocxExtractionOptions, DocxImportResult }

export function extractDocx(file: File, options?: DocxExtractionOptions): Promise<DocxImportResult> {
  return extractDocxShared(file, {
    ...options,
    onWarning: (message) => {
      options?.onWarning?.(message)
      logger.warn(message)
    },
  })
}
