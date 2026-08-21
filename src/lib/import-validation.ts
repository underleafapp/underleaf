import type { ImportSource } from "@/lib/import-model"

export const MAX_IMPORT_PDF_BYTES = 50 * 1024 * 1024
export const MAX_IMPORT_DOCX_BYTES = 25 * 1024 * 1024
export const MAX_IMPORT_PDF_PAGES = 500

export interface ImportFileValidation {
  source: ImportSource
  error: string | null
}

function hasExtension(file: File, extension: string): boolean {
  return file.name.toLowerCase().endsWith(extension)
}

async function readPrefix(file: File, length = 8, signal?: AbortSignal): Promise<Uint8Array> {
  if (signal?.aborted) throw new DOMException("Import cancelled", "AbortError")
  const sliced = typeof file.slice === "function" ? file.slice(0, length) : null
  const blob = sliced ?? file
  const buffer = typeof blob.arrayBuffer === "function"
    ? await blob.arrayBuffer()
    : typeof FileReader !== "undefined"
      ? await new Promise<ArrayBuffer>((resolve, reject) => {
          const reader = new FileReader()
          reader.onerror = () => reject(reader.error ?? new Error("Unable to read file signature"))
          reader.onload = () => resolve(reader.result as ArrayBuffer)
          reader.readAsArrayBuffer(blob)
        })
      : typeof Response !== "undefined"
        ? await new Response(blob).arrayBuffer()
        : await file.arrayBuffer()
  if (signal?.aborted) throw new DOMException("Import cancelled", "AbortError")
  return new Uint8Array(buffer).slice(0, length)
}

function startsWith(bytes: Uint8Array, expected: number[]): boolean {
  return expected.every((value, index) => bytes[index] === value)
}

function looksLikePdf(bytes: Uint8Array): boolean {
  return new TextDecoder().decode(bytes.slice(0, 5)) === "%PDF-"
}

function looksLikeZip(bytes: Uint8Array): boolean {
  return startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])
    || startsWith(bytes, [0x50, 0x4b, 0x05, 0x06])
    || startsWith(bytes, [0x50, 0x4b, 0x07, 0x08])
}

/** Validate both the user-facing type and the file signature before parsing. */
export async function validateImportFile(file: File, signal?: AbortSignal): Promise<ImportFileValidation> {
  const pdfCandidate = file.type === "application/pdf" || hasExtension(file, ".pdf")
  const docxCandidate = file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" || hasExtension(file, ".docx")

  if (!pdfCandidate && !docxCandidate) return { source: "pdf", error: "Unsupported file type. Use a PDF or DOCX file." }
  if (file.size <= 0) return { source: pdfCandidate ? "pdf" : "docx", error: "The selected file is empty." }

  const source: ImportSource = pdfCandidate ? "pdf" : "docx"
  const maxBytes = source === "pdf" ? MAX_IMPORT_PDF_BYTES : MAX_IMPORT_DOCX_BYTES
  if (file.size > maxBytes) {
    return { source, error: `${source === "pdf" ? "PDF" : "Word document"} must be smaller than ${Math.round(maxBytes / (1024 * 1024))}MB.` }
  }

  const prefix = await readPrefix(file, 8, signal)
  if (source === "pdf" && !looksLikePdf(prefix)) return { source, error: "This file is not a valid PDF." }
  if (source === "docx" && !looksLikeZip(prefix)) return { source, error: "This file is not a valid DOCX archive." }

  return { source, error: null }
}
