import { createContext, useContext, type ReactNode } from "react"
import type { BlockType } from "@/types/block"

export type ActiveBlockActions = {
  createNextBlock: (type?: BlockType, data?: Record<string, unknown>) => void
  splitCurrentBlock?: (remainingText: string, newBlockText: string, type?: BlockType) => void
  transformCurrentBlock?: (type: BlockType, data?: Record<string, unknown>) => void
  removeCurrentBlock: () => void
  mergeWithPreviousBlock?: (currentText?: string) => void
  navigateVertical?: (direction: -1 | 1) => void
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
