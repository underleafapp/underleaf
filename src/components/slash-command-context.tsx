import { createContext, useContext, type ReactNode } from "react"
import type { BlockType } from "@/types/block"

export type SlashCommandActions = {
  insertBlock: (type: BlockType) => boolean
  canInsertBlock: (type: BlockType) => boolean
  beginTransaction?: () => void
  cancelTransaction?: () => void
}

const SlashCommandContext = createContext<SlashCommandActions | null>(null)

export function SlashCommandProvider({ actions, children }: {
  actions: SlashCommandActions | null
  children: ReactNode
}) {
  return <SlashCommandContext.Provider value={actions}>{children}</SlashCommandContext.Provider>
}

export function useSlashCommandActions(): SlashCommandActions | null {
  return useContext(SlashCommandContext)
}
