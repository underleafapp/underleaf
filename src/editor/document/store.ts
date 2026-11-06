import { create } from "zustand"
import type { PublishingSettings, VariableDefinition } from "./schema"
import type { DocumentConflict } from "./document-conflict"

export type SaveState = "idle" | "saving" | "saved" | "error" | "conflict"
export type RemoteDocumentAvailability = "available" | "trashed" | "deleted"
/**
 * `off`: the REST autosave path owns persistence. `connecting`: a room is
 * being joined. `live`: the room owns persistence and merges everyone's edits.
 */
export type LiveMode = "off" | "connecting" | "live"
/** The signed-in person's access to the open document. */
export type DocumentRole = "owner" | "editor" | "viewer"
export interface LiveInfo {
  /** Set when this editor shows a local file through a session room. */
  sessionId: string | null
  /** Human-readable room problem, for example a block that failed validation. */
  message: string | null
  /** Local-file sessions: whether the file bridge is connected. */
  disk: "connected" | "disconnected" | null
}

/**
 * Document metadata state for the Plate document surface.
 *
 * The editor value is NOT mirrored here. Plate owns editor content; this
 * store holds everything outside it — identity, title, publishing, variables
 * and the save lifecycle. `globalRevision`/`savedRevision` track dirtiness
 * across both content bumps (touchContent from onValueChange) and metadata
 * edit actions.
 */
export interface DocumentState {
  isLoaded: boolean
  errorReason: string | null
  id: string
  title: string
  publishing: PublishingSettings
  variables: VariableDefinition[]
  saveStatus: SaveState
  globalRevision: number
  savedRevision: number
  createdAt: string | null
  /** Last known server-side drafts.version (conflict detection on save). */
  cloudVersion: number | undefined
  /** Canonical local/remote state captured when a compare-and-swap save conflicts. */
  documentConflict: DocumentConflict | null
  /** True only while conflict recovery replaces Plate's live value. */
  isApplyingRemote: boolean
  /** When true, editing is temporarily locked while an agent turn is running or committing. */
  isMutationLocked: boolean
  /** Incremented whenever a new version snapshot is saved so diff observers can refresh. */
  snapshotRevision: number
  /** Transient activity after an acknowledged clean refresh; never persisted. */
  externalChange: { actor: string; version: number; operationId?: string } | null
  /** Keep the open value recoverable when its cloud target becomes unavailable. */
  remoteAvailability: RemoteDocumentAvailability
  liveMode: LiveMode
  live: LiveInfo
  role: DocumentRole
}

/** All UI and live-agent mutation entry points share the same availability lock. */
export function isDocumentEditingLocked(state: Pick<DocumentState, "isMutationLocked" | "remoteAvailability">): boolean {
  return state.isMutationLocked || state.remoteAvailability !== "available"
}

export interface DocumentActions {
  setIsLoaded: (v: boolean) => void
  setErrorReason: (reason: string | null) => void
  setDocumentIdentity: (id: string, createdAt: string | null) => void
  setTitle: (title: string) => void
  setPublishing: (p: PublishingSettings | ((prev: PublishingSettings) => PublishingSettings)) => void
  setVariables: (v: VariableDefinition[]) => void
  setSaveStatus: (status: SaveState) => void
  touchContent: () => void
  markSaved: (revision?: number) => void
  setCloudVersion: (version?: number) => void
  setDocumentConflict: (conflict: DocumentConflict | null) => void
  setMutationLocked: (locked: boolean) => void
  bumpSnapshotRevision: () => void
  setExternalChange: (change: DocumentState["externalChange"]) => void
  setRemoteAvailability: (availability: RemoteDocumentAvailability) => void
  setLiveMode: (mode: LiveMode) => void
  setLive: (patch: Partial<LiveInfo>) => void
  setRole: (role: DocumentRole) => void
}

const initialState: DocumentState = {
  isLoaded: false,
  errorReason: null,
  id: "",
  title: "Untitled document",
  publishing: {},
  variables: [],
  saveStatus: "idle",
  globalRevision: 0,
  savedRevision: 0,
  createdAt: null,
  cloudVersion: undefined,
  documentConflict: null,
  isApplyingRemote: false,
  isMutationLocked: false,
  snapshotRevision: 0,
  externalChange: null,
  remoteAvailability: "available",
  liveMode: "off",
  live: { sessionId: null, message: null, disk: null },
  role: "owner",
}

export const useDocumentStore = create<DocumentState & DocumentActions>((set) => ({
  ...initialState,

  setIsLoaded: (isLoaded) => set({ isLoaded }),
  setErrorReason: (errorReason) => set({ errorReason }),
  setDocumentIdentity: (id, createdAt) => set({ id, createdAt }),
  setTitle: (title) => set((s) => ({
    title,
    globalRevision: s.globalRevision + 1,
    saveStatus: "idle",
  })),
  setPublishing: (p) => set((s) => ({
    publishing: typeof p === "function" ? p(s.publishing) : p,
    globalRevision: s.globalRevision + 1,
    saveStatus: "idle",
  })),
  setVariables: (variables) => set((s) => ({
    variables,
    globalRevision: s.globalRevision + 1,
    saveStatus: "idle",
  })),
  setSaveStatus: (saveStatus) => set({ saveStatus }),
  touchContent: () => set((s) => ({ globalRevision: s.globalRevision + 1 })),
  markSaved: (revision) => set((s) => ({
    savedRevision: Math.max(s.savedRevision, revision ?? s.globalRevision),
    saveStatus: "saved",
  })),
  setCloudVersion: (cloudVersion) => set({ cloudVersion }),
  setDocumentConflict: (documentConflict) => set({ documentConflict }),
  setMutationLocked: (isMutationLocked) => set({ isMutationLocked }),
  bumpSnapshotRevision: () => set((s) => ({ snapshotRevision: s.snapshotRevision + 1 })),
  setExternalChange: (externalChange) => set({ externalChange }),
  setRemoteAvailability: (remoteAvailability) => set({ remoteAvailability }),
  setLiveMode: (liveMode) => set({ liveMode }),
  setLive: (patch) => set((s) => ({ live: { ...s.live, ...patch } })),
  setRole: (role) => set({ role }),
}))

export type DocumentMetadata = Pick<DocumentState, "id" | "title" | "publishing" | "variables" | "createdAt">
/** Best-effort reset used between document switches; keeps no editor mirror. */
export function resetDocumentStore(): void {
  useDocumentStore.setState({
    ...initialState,
    publishing: {},
    variables: [],
    createdAt: null,
    isLoaded: false,
    errorReason: null,
    id: "",
    title: "Untitled document",
    saveStatus: "idle",
    documentConflict: null,
    globalRevision: 0,
    savedRevision: 0,
    isMutationLocked: false,
    snapshotRevision: 0,
  })
}
