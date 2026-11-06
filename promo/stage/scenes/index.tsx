import { createRoot } from "react-dom/client"
import { AgentScene } from "./agent"
import { BlocksScene } from "./blocks"
import { PreviewScene } from "./preview"
import { TogetherScene } from "./together"
import { HistoryScene } from "./history"
import { AiScene } from "./ai"
import { TemplatesScene } from "./templates"
import { ExportScene } from "./export"
import { H, W } from "./shared"

export const SCENES = { templates: TemplatesScene, ai: AiScene, export: ExportScene, agent: AgentScene, blocks: BlocksScene, preview: PreviewScene, together: TogetherScene, history: HistoryScene }

export function mount(name: string) {
  const Scene = SCENES[name as keyof typeof SCENES] ?? AgentScene
  const root = document.getElementById("root")!
  root.style.width = `${W}px`
  root.style.height = `${H}px`
  createRoot(root).render(<Scene />)
  ;(window as unknown as { __promoReady?: boolean }).__promoReady = true
}
