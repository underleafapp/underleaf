import { z } from "zod"
import type { DocumentTarget } from "@underleaf/contracts/agent/targets"
import type { Diagnostic } from "@underleaf/contracts/agent/results"
import type { UnderleafDocument } from "@underleaf/document-core/schema"

export type RenderFormat = "pdf" | "png" | "html" | "markdown" | "docx" | "latex" | "web" | "slides" | "email"

export const DOCUMENT_ASSET_SCHEMA = z.object({
  nodeId: z.string().trim().min(1).max(500),
  assetId: z.string().trim().min(1).max(512),
  mimeType: z.string().trim().min(1).max(256),
  sha256: z.string().regex(/^[a-f0-9]{64}$/i),
  bytes: z.custom<Uint8Array>((value) => value instanceof Uint8Array, "Asset bytes must be a Uint8Array"),
  width: z.number().finite().positive().optional(),
  height: z.number().finite().positive().optional(),
}).strict()

export interface DocumentAsset {
  nodeId: string
  assetId: string
  mimeType: string
  sha256: string
  bytes: Uint8Array
  width?: number
  height?: number
}

export interface RevisionedDocumentCapture {
  document: UnderleafDocument
  revision: string
  assets: readonly DocumentAsset[]
}

export interface OperationContext {
  signal?: AbortSignal
  onProgress?: (progress: { completed: number; total: number; message?: string }) => void
}

export interface RenderRequest {
  target: DocumentTarget
  capture: RevisionedDocumentCapture
  format: RenderFormat
  options?: Readonly<Record<string, unknown>>
  pages?: readonly number[]
  ppi?: number
}

export interface RenderArtifact {
  fileName: string
  mimeType: string
  byteLength: number
  sha256: string
  bytes: Uint8Array
}

export interface RenderResult {
  artifact: RenderArtifact
  diagnostics: readonly Diagnostic[]
  pageCount?: number
  provenance: {
    documentId: string
    revision: string
    rendererVersion: string
    fontCatalogVersion?: string
    templateVersion?: string
    assets: readonly { nodeId: string; assetId: string; sha256: string }[]
  }
}

export interface RenderService {
  render(request: RenderRequest, context?: OperationContext): Promise<RenderResult>
}
