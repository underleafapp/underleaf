import { useEffect, useRef, useState } from "react"
import { AGENT_SCOPE_LABELS, type AgentGrant } from "@underleaf/contracts/auth/agent"
import { Button } from "@/components/ui/button"
import { useAuthStore } from "@/lib/auth-store"
import { agentAccessClient } from "@/features/agent-access/client"
import { AgentSetupGuide } from "./agent-setup-guide"

export function AgentConnectionsSection() {
  const user = useAuthStore((state) => state.user)
  if (!user) return <section><h2 className="text-xl font-semibold">Agent connections</h2><p className="mt-6">Sign in to manage connections.</p></section>
  return <Connections key={user.id} />
}

function Connections() {
  const [grants, setGrants] = useState<AgentGrant[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [revoking, setRevoking] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const pendingRevoke = useRef<AbortController | null>(null)
  useEffect(() => () => { pendingRevoke.current?.abort() }, [])

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError(null)
    setGrants([])
    void agentAccessClient.grants(controller.signal).then((result) => {
      if (!controller.signal.aborted) setGrants(result.grants.filter((grant) => grant.revokedAt === null))
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Unable to load connections.")
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [attempt])

  async function revoke(id: string) {
    if (pendingRevoke.current) return
    const controller = new AbortController()
    pendingRevoke.current = controller
    setRevoking(id)
    setError(null)
    try {
      await agentAccessClient.revoke(id, controller.signal)
      if (!controller.signal.aborted) setGrants((current) => current.filter((grant) => grant.id !== id))
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Unable to revoke this connection.")
    } finally { pendingRevoke.current = null; if (!controller.signal.aborted) setRevoking(null) }
  }

  return <section>
    <h2 className="text-xl font-semibold">Agent connections</h2>
    <p className="mt-2 text-sm text-muted-foreground">Use Underleaf from Claude Code, Codex or a terminal. Sign in with <code>underleaf auth login</code>, then run <code>underleaf connect claude</code> or <code>underleaf connect codex</code>.</p>
    <p className="mt-2 text-sm text-muted-foreground">Connected agents can use the access you granted. Revoke a connection here to stop its cloud access.</p>
    <AgentSetupGuide />
    {loading ? <p className="mt-6" role="status">Loading connections…</p>
      : <>
        {error && <div className="mt-6"><p role="alert">{error}</p><Button variant="outline" className="mt-3" onClick={() => setAttempt((value) => value + 1)}>Try again</Button></div>}
        {!error && grants.length === 0 && <p className="mt-6 text-sm text-muted-foreground">No connected agents.</p>}
        <ul className="mt-6 space-y-3">{grants.map((grant) => <li key={grant.id} className="rounded-xl border p-4">
          <div className="flex items-start justify-between gap-4"><div>
            <h3 className="font-medium">{grant.name}</h3>
            <p className="mt-1 text-xs text-muted-foreground">{grant.lastUsedAt === null ? "Not used yet" : `Last used ${new Date(grant.lastUsedAt).toLocaleString()}`}</p>
            <p className="mt-2 text-xs text-muted-foreground">{grant.scopes.map(scope => AGENT_SCOPE_LABELS[scope]).join(" · ")}</p>
          </div><Button variant="outline" disabled={revoking !== null} onClick={() => { void revoke(grant.id) }}>{revoking === grant.id ? "Revoking…" : "Revoke"}</Button></div>
        </li>)}</ul>
      </>}
  </section>
}
