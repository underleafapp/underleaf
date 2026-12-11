import type { Value } from "platejs"

import { useEditorRef } from "platejs/react"

import type { EditorKit } from "./editor-kit"

export type { Value }

export type UnderleafPlugin = (typeof EditorKit)[number]

export function useUnderleafEditorRef() {
  return useEditorRef()
}
