import type { Value } from "platejs"
import { hasUploadingImages, useUploadStore } from "@/lib/upload-store"
import { useDocumentStore } from "@/editor/document/store"
import type { LiveEditorBinding } from "./runtime"

export type AgentExportFormat = "pdf" | "underleaf" | "markdown" | "html" | "typst" | "docx"
export const MAX_AGENT_ARTIFACT_BYTES = 8 * 1024 * 1024

function assertRevision(binding: LiveEditorBinding, documentId: string, expectedRevision: string, signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException("Export cancelled.", "AbortError")
  if (!binding.isCurrent()) throw new Error("This document is no longer open.")
  const current = binding.port.read()
  if (current.documentId !== documentId || current.revision !== expectedRevision) throw new Error("The document changed. Read its current revision and try again.")
  return current
}

function encodeBytes(bytes: Uint8Array): string {
  let binary = ""
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192))
  }
  return btoa(binary)
}

/** Reuse the regular exporters against a captured, verified live revision. */
export async function exportLiveDocument(
  binding: LiveEditorBinding,
  request: { documentId: string; expectedRevision: string; format: AgentExportFormat; download: boolean },
  signal?: AbortSignal,
) {
  const current = assertRevision(binding, request.documentId, request.expectedRevision, signal)
  if (hasUploadingImages(useUploadStore.getState().uploads)) throw new Error("Wait for image uploads to finish before exporting.")
  const snapshot = structuredClone(current.snapshot)
  const createdAt = useDocumentStore.getState().createdAt ?? undefined
  const { createExportJob } = await import("@/editor/export/export-job")
  const input: Parameters<typeof createExportJob>[0] = {
    format: request.format, title: snapshot.title, value: snapshot.content as Value,
    publishing: snapshot.publishing, variables: snapshot.variables, id: current.documentId, createdAt,
  }
  let diagnostics: string[] = []
  if (request.format === "pdf" || request.format === "typst") {
    const compile = await import("@/editor/export/typst/compile")
    if (request.format === "pdf") {
      const result = await compile.compilePlateToPdf(input.value!, snapshot, signal)
      input.pdfBytes = result.pdf
      diagnostics = result.diagnostics.map((item) => item.message).slice(0, 20)
    } else input.typstText = (await compile.buildDocumentArtifact(input.value!, snapshot, signal)).source
  } else if (request.format === "markdown") {
    const { plateToMarkdown } = await import("@/editor/export/markdown")
    input.markdownText = plateToMarkdown(input.value!, { variables: snapshot.variables })
  } else if (request.format === "html") {
    const { plateToHtml } = await import("@/editor/export/html")
    input.htmlText = await plateToHtml(input.value!, { variables: snapshot.variables })
  } else if (request.format === "docx") {
    const { checkDocxExport } = await import("@/lib/payments")
    if (!(await checkDocxExport()).allowed) throw new Error("Word export requires an account with available export quota.")
  }
  assertRevision(binding, request.documentId, request.expectedRevision, signal)
  const job = await createExportJob(input)
  if (job.blob.size > MAX_AGENT_ARTIFACT_BYTES) throw new Error("This export exceeds the 8 MiB agent artifact limit. Use the regular export dialog for larger files.")
  const bytesBase64 = encodeBytes(new Uint8Array(await job.blob.arrayBuffer()))
  assertRevision(binding, request.documentId, request.expectedRevision, signal)
  if (request.download) {
    const { downloadBlob } = await import("@/lib/file-download")
    assertRevision(binding, request.documentId, request.expectedRevision, signal)
    downloadBlob(job.blob, job.filename)
  }
  return {
    success: true, documentId: current.documentId, revision: current.revision,
    filename: job.filename, mimeType: job.blob.type, byteLength: job.blob.size,
    bytesBase64, downloadInitiated: request.download, diagnostics,
  }
}
