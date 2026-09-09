import { createContext, useContext } from "react"

export interface CodeRunRequest {
  draftId: string
  blockId: string
  code: string
  language: string
}

export const CodeRunContext = createContext<((request: CodeRunRequest) => void) | null>(null)

export function useCodeRun(): ((request: CodeRunRequest) => void) | null {
  return useContext(CodeRunContext)
}
