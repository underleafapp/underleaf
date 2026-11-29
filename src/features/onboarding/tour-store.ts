import { create } from "zustand"

/**
 * Where the person is in the onboarding tour, kept in this browser so the
 * tour carries over from the home screen into the editor and survives a
 * reload. `unseen`: never offered. `active`: running. `paused`: tucked away,
 * one click to resume. `dismissed` and `done` keep it quiet until it is
 * started again from the menu or the command palette.
 */
export type TourStatus = "unseen" | "active" | "paused" | "dismissed" | "done"

export interface TourState {
  status: TourStatus
  /** Quests done or skipped, by id. */
  finished: string[]
  /** Bumped on every start, so work begun in an earlier run (a cheer, a baseline) is dropped. */
  run: number
  start: () => void
  pause: () => void
  resume: () => void
  dismiss: () => void
  finish: (questId: string) => void
  complete: () => void
}

export const TOUR_STORAGE_KEY = "underleaf-onboarding"
const STATUSES: TourStatus[] = ["unseen", "active", "paused", "dismissed", "done"]

function load(): Pick<TourState, "status" | "finished"> {
  try {
    const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(TOUR_STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) as { status?: unknown; finished?: unknown } : {}
    const status = STATUSES.find((candidate) => candidate === parsed.status) ?? "unseen"
    const finished = Array.isArray(parsed.finished) ? parsed.finished.filter((id): id is string => typeof id === "string") : []
    return { status, finished }
  } catch {
    return { status: "unseen", finished: [] }
  }
}

function save({ status, finished }: Pick<TourState, "status" | "finished">) {
  try { localStorage.setItem(TOUR_STORAGE_KEY, JSON.stringify({ status, finished })) } catch { /* private mode */ }
}

export const useTourStore = create<TourState>((set, get) => {
  const update = (next: Partial<Pick<TourState, "status" | "finished">>) => {
    set(next)
    save(get())
  }
  return {
    ...load(),
    run: 0,
    start: () => { set({ run: get().run + 1 }); update({ status: "active", finished: [] }) },
    pause: () => update({ status: "paused" }),
    resume: () => update({ status: "active" }),
    dismiss: () => update({ status: "dismissed" }),
    finish: (questId) => {
      const { finished } = get()
      if (!finished.includes(questId)) update({ finished: [...finished, questId] })
    },
    complete: () => update({ status: "done" }),
  }
})
