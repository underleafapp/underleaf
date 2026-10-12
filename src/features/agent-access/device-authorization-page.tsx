import { useEffect, useRef, useState } from "react"
import { AGENT_SCOPE_LABELS } from "@underleaf/contracts/auth/agent"
import { Button } from "@/components/ui/button"
import { useAuthStore, type User } from "@/lib/auth-store"
import { agentAccessClient } from "./client"

type Authorization = Awaited<ReturnType<typeof agentAccessClient.authorization>>["authorization"]
type PageState =
  | { kind: "loading" }
  | { kind: "ready"; authorization: Authorization }
  | { kind: "error"; message: string }
  | { kind: "finished"; approved: boolean }

export function DeviceAuthorizationPage({ code }: { code: string }) {
  const user = useAuthStore((state) => state.user)
  const loading = useAuthStore((state) => state.loading)
  return <main className="mx-auto flex min-h-[70vh] max-w-lg flex-col justify-center px-6 py-12">
    <h1 className="text-2xl font-semibold">Connect Underleaf</h1>
    {!code ? <p className="mt-4" role="alert">Open the connection link provided by Underleaf CLI.</p>
      : loading ? <p className="mt-4" role="status">Checking your account…</p>
      : !user ? <>
        <p className="mt-4 text-muted-foreground">Sign in to connect your local agent to your Underleaf documents.</p>
        <Button className="mt-6" onClick={() => { window.location.assign(agentAccessClient.signInUrl(code)) }}>Sign in</Button>
      </> : <AuthorizationRequest key={`${user.id}:${code}`} code={code} user={user} />}
  </main>
}

function AuthorizationRequest({ code, user }: { code: string; user: User }) {
  const [state, setState] = useState<PageState>({ kind: "loading" })
  const [submitting, setSubmitting] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const pendingDecision = useRef<AbortController | null>(null)
  useEffect(() => () => { pendingDecision.current?.abort() }, [])

  useEffect(() => {
    const controller = new AbortController()
    setState({ kind: "loading" })
    void agentAccessClient.authorization(code, controller.signal).then(({ authorization }) => {
      if (!controller.signal.aborted) setState(authorization.status === "pending"
        ? { kind: "ready", authorization }
        : { kind: "finished", approved: authorization.status === "approved" })
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setState({ kind: "error", message: error instanceof Error ? error.message : "Unable to load this connection request." })
    })
    return () => controller.abort()
  }, [user.id, code, attempt])

  async function decide(approved: boolean) {
    if (pendingDecision.current || state.kind !== "ready") return
    const controller = new AbortController()
    pendingDecision.current = controller
    setSubmitting(true)
    try {
      const result = await agentAccessClient.decide(code, approved, controller.signal)
      if (!controller.signal.aborted) setState({ kind: "finished", approved: result.status === "approved" })
    } catch (error) {
      if (!controller.signal.aborted) setState({ kind: "error", message: error instanceof Error ? error.message : "Unable to finish connecting. Try again." })
    } finally { pendingDecision.current = null; if (!controller.signal.aborted) setSubmitting(false) }
  }

  return <>
          <p className="mt-2 text-sm text-muted-foreground">{user.email}</p>
          {state.kind === "loading" && <p className="mt-4" role="status">Loading connection request…</p>}
          {state.kind === "error" && <>
            <p className="mt-4" role="alert">{state.message}</p>
            <Button className="mt-4" variant="outline" onClick={() => setAttempt((value) => value + 1)}>Try again</Button>
          </>}
          {state.kind === "finished" && <p className="mt-4" role="status">{state.approved ? "Connected. Return to your terminal or agent to continue." : "Connection declined. You can close this page."}</p>}
          {state.kind === "ready" && <>
            <p className="mt-5"><strong>{state.authorization.clientName}</strong> requests access to your account.</p>
            <p className="mt-2 text-sm text-muted-foreground">Check that the code matches your terminal: <strong className="font-mono text-foreground">{state.authorization.userCode}</strong></p>
            <ul className="mt-4 list-disc space-y-1 pl-5 text-sm">{state.authorization.scopes.map((scope) => <li key={scope}>{AGENT_SCOPE_LABELS[scope]}</li>)}</ul>
            <p className="mt-4 text-sm text-muted-foreground">You can revoke this connection in Settings.</p>
            <div className="mt-6 flex gap-3">
              <Button disabled={submitting} onClick={() => { void decide(true) }}>{submitting ? "Connecting…" : "Connect"}</Button>
              <Button variant="outline" disabled={submitting} onClick={() => { void decide(false) }}>Decline</Button>
            </div>
          </>}
  </>
}
