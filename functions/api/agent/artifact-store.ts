import {
  loadProviderContextArtifact,
  loadProviderContextArtifactReference,
  loadStagedSnapshotArtifact,
  saveProviderContextArtifact,
  saveStagedSnapshotArtifact,
  type ProviderContextArtifact,
  type StagedSnapshotArtifact,
  type TurnArtifactIdentity,
} from "./repositories/turn-artifacts"

/** The stable identity used for every artifact belonging to a turn. */
export function turnArtifactIdentity(userId: string, sessionId: string, turnId: string): TurnArtifactIdentity {
  return { userId, sessionId, turnId }
}

export type StagedSnapshotPayload = StagedSnapshotArtifact
export type ProviderContextPayload = ProviderContextArtifact

export async function saveStagedSnapshot(
  bucket: R2Bucket | undefined,
  userId: string,
  sessionId: string,
  turnId: string,
  snapshot: StagedSnapshotPayload,
): Promise<string> {
  return saveStagedSnapshotArtifact(bucket, turnArtifactIdentity(userId, sessionId, turnId), snapshot)
}

export async function loadStagedSnapshot(
  bucket: R2Bucket | undefined,
  userId: string,
  sessionId: string,
  turnId: string,
): Promise<StagedSnapshotPayload | null> {
  return loadStagedSnapshotArtifact(bucket, turnArtifactIdentity(userId, sessionId, turnId))
}

/** Load a staged snapshot from an API environment without exposing its bucket to routes. */
export async function loadStagedSnapshotForEnv(
  env: { DATA_BUCKET?: R2Bucket },
  userId: string,
  sessionId: string,
  turnId: string,
): Promise<StagedSnapshotPayload | null> {
  return loadStagedSnapshot(env.DATA_BUCKET, userId, sessionId, turnId)
}

export async function saveProviderContext(
  bucket: R2Bucket | undefined,
  userId: string,
  sessionId: string,
  turnId: string,
  context: ProviderContextPayload,
): Promise<string> {
  return saveProviderContextArtifact(bucket, turnArtifactIdentity(userId, sessionId, turnId), context)
}

export async function loadProviderContext(
  bucket: R2Bucket | undefined,
  userId: string,
  sessionId: string,
  turnId: string,
): Promise<ProviderContextPayload | null> {
  return loadProviderContextArtifact(bucket, turnArtifactIdentity(userId, sessionId, turnId))
}

/** Load a session's promoted context, which belongs to a previous turn. */
export async function loadPromotedProviderContext(
  bucket: R2Bucket | undefined,
  reference: string,
  userId: string,
  sessionId: string,
): Promise<ProviderContextPayload | null> {
  return loadProviderContextArtifactReference(bucket, reference, { userId, sessionId })
}
