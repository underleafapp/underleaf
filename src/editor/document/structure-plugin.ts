import { createPlatePlugin } from "platejs/react"
import { notifyStructure } from "./structure"

/** Calls `notifyStructure` after every change of the editor's value, so `useStructureSelector` hooks wake only when the structure changed. */
export const StructurePlugin = createPlatePlugin({
  key: "ulStructure",
  handlers: { onChange: ({ editor }) => notifyStructure(editor) },
})
