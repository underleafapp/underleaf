import { useRef, useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { copyText } from "@/lib/clipboard"

const COMMANDS = [
  { label: "Sign in once", command: "underleaf auth login" },
  { label: "Connect Claude Code", command: "underleaf connect claude --root ~/Documents" },
  { label: "Connect Codex", command: "underleaf connect codex --root ~/Documents" },
  { label: "Check the connection", command: "underleaf connect claude --check --json" },
  { label: "Check the installation", command: "underleaf doctor --json" },
] as const

/** Account setup lives in Settings; editing needs no access overlay. */
export function AgentSetupGuide() {
  const [feedback, setFeedback] = useState<string | null>(null)
  const mounted = useRef(false)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  async function copy(command: string) {
    const copied = await copyText(command)
    if (mounted.current) setFeedback(copied ? "Command copied." : "Unable to copy. Select and copy the command below.")
  }
  return <details className="mt-4 rounded-xl border p-4">
    <summary className="cursor-pointer text-sm font-medium">Use with Codex or a terminal</summary>
    <div className="mt-4 space-y-4 text-sm">
      <p>The CLI is currently an internal build. Install a verified Underleaf release with its included installer, then add its command folder to your PATH. The release includes its own runtime, fonts, document compiler, diagram renderer and English OCR.</p>
      <p>For cloud documents, sign in once and approve the named connection. Local documents work without a cloud account. Codex and the terminal share the same connection.</p>
      <ol className="space-y-3">{COMMANDS.map(({ label, command }) => <li key={command}>
        <div className="flex items-center justify-between gap-3"><span>{label}</span><Button size="sm" variant="ghost" aria-label={`Copy ${label.toLowerCase()} command`} onClick={() => { void copy(command) }}>Copy</Button></div>
        <code className="mt-1 block overflow-x-auto rounded bg-muted p-2 text-xs">{command}</code>
      </li>)}</ol>
      <p>Other agents can start <code>underleaf mcp serve</code>. Use <code>--root /path/to/documents</code> to choose the local folder. Browser tools are already available in compatible browsers; use <code>underleaf connect codex --live</code> to include an explicit live-page connection.</p>
      {feedback && <p role="status" className="text-muted-foreground">{feedback}</p>}
    </div>
  </details>
}
