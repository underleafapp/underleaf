import { common, createLowlight } from "lowlight"

// Keep one registry for both interactive and static Plate code-block kits.
// Additional grammars can be registered by an interaction-driven adapter.
export const lowlight = createLowlight(common)
