import { create } from "zustand"
import { desktopApp } from "@/lib/desktop-app"

/**
 * Comments: notes left on blocks, for the writer or for the agent ("tighten this"). Underleaf has
 * no collaboration, so a comment is only a block, some text and whether it is done. The app keeps
 * them beside the file (`.<name>.comments.json`) and an agent reads and finishes them over MCP.
 */
export interface BlockComment {
  id: string
  blockId: string
  body: string
  createdAt: string
  done?: boolean
}

type Change =
  | { op: "add", blockId: string, body: string }
  | { op: "edit", commentId: string, body: string }
  | { op: "done" | "reopen" | "delete", commentId: string }

interface CommentsState {
  path: string | undefined
  comments: BlockComment[]
  /** The block a new comment is being written for. */
  draftBlockId: string | undefined
  /** Bumped when something asks the panel to open on the comments. */
  openRequest: number
  connect(path: string | undefined): void
  startDraft(blockId: string): void
  cancelDraft(): void
  change(change: Change): Promise<void>
}

/** What the file holds, dropping whatever is malformed. */
export function parseComments(raw: unknown): BlockComment[] {
  const list = (raw as { comments?: unknown } | null)?.comments
  if (!Array.isArray(list)) return []
  return list.flatMap((item) => {
    const c = item as Partial<BlockComment>
    if (typeof c?.id !== "string" || typeof c.blockId !== "string" || typeof c.body !== "string") return []
    return [{ id: c.id, blockId: c.blockId, body: c.body, createdAt: typeof c.createdAt === "string" ? c.createdAt : "", ...(c.done ? { done: true } : {}) }]
  })
}

let stop: (() => void) | undefined

export const useCommentsStore = create<CommentsState>((set, get) => ({
  path: undefined,
  comments: [],
  draftBlockId: undefined,
  openRequest: 0,
  connect(path) {
    stop?.()
    stop = undefined
    set({ path, comments: [], draftBlockId: undefined })
    const editor = desktopApp()?.editor
    if (!path || !editor?.comments) return
    let live = true
    void editor.comments(path).then((raw) => { if (live && get().path === path) set({ comments: parseComments(raw) }) }, () => {})
    const unsubscribe = editor.onCommentsChanged?.((change) => { if (live && change.path === path) set({ comments: parseComments(change.comments) }) })
    stop = () => { live = false; unsubscribe?.() }
  },
  startDraft: (blockId) => set((state) => ({ draftBlockId: blockId, openRequest: state.openRequest + 1 })),
  cancelDraft: () => set({ draftBlockId: undefined }),
  async change(change) {
    const { path } = get()
    const editor = desktopApp()?.editor
    if (!path || !editor?.changeComments) return
    // Show the change at once; the file's answer replaces it.
    if (change.op === "done" || change.op === "reopen") set((s) => ({ comments: s.comments.map((c) => (c.id === change.commentId ? { ...c, done: change.op === "done" } : c)) }))
    if (change.op === "delete") set((s) => ({ comments: s.comments.filter((c) => c.id !== change.commentId) }))
    if (change.op === "add") set({ draftBlockId: undefined })
    try {
      const raw = await editor.changeComments(path, [change])
      if (get().path === path) set({ comments: parseComments(raw) })
    } catch {
      const raw = await editor.comments(path).catch(() => undefined)
      if (raw && get().path === path) set({ comments: parseComments(raw) })
    }
  },
}))

export const openComments = (comments: readonly BlockComment[]) => comments.filter((c) => !c.done)
