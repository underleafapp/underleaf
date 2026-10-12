export interface ArtifactResultStore {
  directory: string | null
  count: number
  totalBytes: number
}

export function createArtifactResultStore(): ArtifactResultStore
export function storeArtifactResult(value: unknown, store: ArtifactResultStore): Promise<unknown>
