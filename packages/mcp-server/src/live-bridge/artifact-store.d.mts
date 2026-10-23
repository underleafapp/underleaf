export interface ArtifactResultStore {
  directory: string | null
  count: number
  totalBytes: number
  queue: Promise<void>
  closed: boolean
}

export function createArtifactResultStore(): ArtifactResultStore
export function storeArtifactResult(value: unknown, store: ArtifactResultStore): Promise<unknown>
export function disposeArtifactResultStore(store: ArtifactResultStore): Promise<void>
