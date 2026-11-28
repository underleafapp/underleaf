import type { RenderDiagnostic } from "@/lib/compile-errors"

/** A media file resolved for printing, keyed by the Plate node it belongs to. */
export interface ResolvedAsset {
  id: string
  ext: string
  file: File
}

export interface AssetManifest {
  byNodeId: ReadonlyMap<string, ResolvedAsset>
  diagnostics: RenderDiagnostic[]
  /** Buffers that can be transferred to a worker; never embedded in Plate nodes. */
  transferables: ArrayBuffer[]
}
