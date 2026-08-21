import { createContext, useContext, type ReactNode } from "react"

export type ActiveBlockActions = {
  createNextBlock: () => void
  removeCurrentBlock: () => void
}

const ActiveBlockActionsContext = createContext<ActiveBlockActions | null>(null)

export function ActiveBlockActionsProvider({ actions, children }: {
  actions: ActiveBlockActions | null
  children: ReactNode
}) {
  return <ActiveBlockActionsContext.Provider value={actions}>{children}</ActiveBlockActionsContext.Provider>
}

export function useActiveBlockActions(): ActiveBlockActions | null {
  return useContext(ActiveBlockActionsContext)
}
