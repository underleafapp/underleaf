import { create } from "zustand"
import type { PublishingSettings, VariableDefinition } from "./schema"

export type SaveState = "idle" | "saving" | "saved" | "error"
/**
 * `off`: no room is joined yet. `connecting`: the file's room is being
 * joined. `live`: the room owns persistence and saves to the file.
 */
export type LiveMode = "off" | "connecting" | "live"
export interface LiveInfo {
  /** The local editor session showing this file. */
  sessionId: string | null
  /** Human-readable room problem, for example a block that failed validation. */
  message: string | null
  /** Whether the file bridge is connected. */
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
  /** Why the document could not be opened, in the engine's words (such as a validation problem). */
  errorDetail?: string
  id: string
  title: string
  publishing: PublishingSettings
  variables: VariableDefinition[]
  saveStatus: SaveState
  /** Why the last save failed (may be empty), until one works again; null while saving works. */
  saveError: string | null
  globalRevision: number
  savedRevision: number
  createdAt: string | null
  /** The room's last acknowledged version of the file. */
  cloudVersion: number | undefined
  /** When true, editing is temporarily locked. */
  isMutationLocked: boolean
  liveMode: LiveMode
  live: LiveInfo
}

/** All UI mutation entry points share the same lock. */
export function isDocumentEditingLocked(state: Pick<DocumentState, "isMutationLocked">): boolean {
  return state.isMutationLocked
}

export interface DocumentActions {
  setIsLoaded: (v: boolean) => void
  setErrorReason: (reason: string | null) => void
  setDocumentIdentity: (id: string, createdAt: string | null) => void
  setTitle: (title: string) => void
  setPublishing: (p: PublishingSettings | ((prev: PublishingSettings) => PublishingSettings)) => void
  setVariables: (v: VariableDefinition[]) => void
  setSaveStatus: (status: SaveState) => void
  setSaveError: (reason: string) => void
  touchContent: () => void
  markSaved: (revision?: number) => void
  setCloudVersion: (version?: number) => void
  setMutationLocked: (locked: boolean) => void
  setLiveMode: (mode: LiveMode) => void
  setLive: (patch: Partial<LiveInfo>) => void
}

const initialState: DocumentState = {
  isLoaded: false,
  errorReason: null,
  errorDetail: undefined,
  id: "",
  title: "Untitled document",
  publishing: {},
  variables: [],
  saveStatus: "idle",
  saveError: null,
  globalRevision: 0,
  savedRevision: 0,
  createdAt: null,
  cloudVersion: undefined,
  isMutationLocked: false,
  liveMode: "off",
  live: { sessionId: null, message: null, disk: null },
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
  setSaveError: (saveError) => set({ saveStatus: "error", saveError }),
  touchContent: () => set((s) => ({ globalRevision: s.globalRevision + 1 })),
  markSaved: (revision) => set((s) => ({
    savedRevision: Math.max(s.savedRevision, revision ?? s.globalRevision),
    saveStatus: "saved",
    saveError: null,
  })),
  setCloudVersion: (cloudVersion) => set({ cloudVersion }),
  setMutationLocked: (isMutationLocked) => set({ isMutationLocked }),
  setLiveMode: (liveMode) => set({ liveMode }),
  setLive: (patch) => set((s) => ({ live: { ...s.live, ...patch } })),
}))

export type DocumentMetadata = Pick<DocumentState, "id" | "title" | "publishing" | "variables" | "createdAt">
/** Reset before a session loads; keeps no editor mirror. */
export function resetDocumentStore(): void {
  useDocumentStore.setState({
    ...initialState,
    publishing: {},
    variables: [],
    live: { sessionId: null, message: null, disk: null },
  })
}
