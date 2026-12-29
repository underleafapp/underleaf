import type { BrowserWindow, WebContents } from "electron"
import * as attention from "./attention"
import { engine } from "./engine"

export function streamAgent(sender: WebContents, window: BrowserWindow | null, cmd: string, args: Record<string, unknown>) {
  const id = args.__stream
  const { __stream: _, ...rest } = args
  const send = (channel: string, ...payload: unknown[]) => { if (!sender.isDestroyed()) sender.send(channel, id, ...payload) }
  // The reply to `invoke` and these messages travel on different channels and may arrive in either order, so the
  // stream ends with a message of its own, after its last event; the page waits for both (preload.ts).
  const running = engine.call(cmd, rest, (event) => send("underleaf:stream", event)).finally(() => send("underleaf:stream-end"))
  if (cmd === "agents_run") {
    // A window closed mid-run takes its agent with it: nothing may keep writing to a document with no Stop button.
    const { sessionId } = (rest.request ?? {}) as { sessionId?: string }
    const stop = () => void engine.call("agents_cancel", { sessionId }).catch(() => {})
    const forget = () => { sender.removeListener("destroyed", stop) }
    sender.once("destroyed", stop)
    running.then(forget, forget)
    // A turn that ends while the person is in another app gets a notification.
    running.then(() => attention.agentFinished(window, false), (error) => {
      if (!/cancel/i.test(String(error))) attention.agentFinished(window, true)
    })
  }
  return running
}
