import { createFileRoute, redirect } from "@tanstack/react-router"
import { useState, useEffect } from "react"
import { CopySimpleIcon, CheckIcon, ArrowLeftIcon, ShareNetworkIcon } from "@phosphor-icons/react"
import { toast } from "sonner"
import { AppSidebar } from "@/components/app-sidebar"

interface InviteCode {
  id: string
  code: string
  used_by_email: string | null
  used_at: number | null
  created_at: number
}

export const Route = createFileRoute("/invites")({
  beforeLoad: async () => {
    const { getInitialAuthCheck } = await import("@/lib/auth")
    const user = await getInitialAuthCheck()
    if (!user) {
      throw redirect({ to: "/" })
    }
    const me = await fetch("/api/auth/me", { credentials: "same-origin" })
      .then(async (r) => {
        if (!r.ok) return { waitlist: null }
        return r.json() as Promise<{ waitlist: { access_granted: boolean } }>
      })
    if (!me.waitlist?.access_granted) {
      throw redirect({ to: "/waitlist" })
    }
  },
  component: InvitesPage,
})

function InvitesPage() {
  const [codes, setCodes] = useState<InviteCode[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    loadCodes()
  }, [])

  const loadCodes = async () => {
    setLoading(true)
    try {
      const res = await fetch("/api/waitlist/invites", { credentials: "same-origin" })
      if (res.ok) {
        const data = await res.json()
        setCodes(data.codes || [])
      } else if (res.status === 403) {
        toast.error("You don't have access to invite codes")
      }
    } catch {
      // ignore
    } finally {
      setLoading(false)
    }
  }

  const copyCode = (code: string) => {
    navigator.clipboard.writeText(code)
    toast.success("Invite code copied!")
  }

  const shareCode = async (code: string) => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: "Join me on Underleaf",
          text: `I'm using Underleaf to create beautiful PDFs. Use my invite code ${code} to get early access!`,
          url: `${window.location.origin}/waitlist`,
        })
      } catch {
        // user cancelled
      }
    } else {
      copyCode(code)
    }
  }

  const unused = codes.filter((c) => !c.used_at)
  const used = codes.filter((c) => c.used_at)

  return (
    <div className="min-h-screen bg-background">
      <AppSidebar />

      <div className="lg:pl-60">
        <div className="max-w-2xl mx-auto p-6 space-y-8">
          <div className="flex items-center gap-3">
            <a
              href="/home"
              className="size-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            >
              <ArrowLeftIcon className="size-4" />
            </a>
            <div>
              <h1 className="font-pixel text-xl tracking-tight">Invite Codes</h1>
              <p className="text-sm text-muted-foreground">
                Share these codes with friends to give them early access
              </p>
            </div>
          </div>

          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">
                Unused ({unused.length})
              </h2>
            </div>

            {loading ? (
              <div className="text-sm text-muted-foreground">Loading...</div>
            ) : unused.length === 0 ? (
              <div className="p-6 rounded-xl border border-dashed text-center">
                <p className="text-sm text-muted-foreground">No invite codes available</p>
              </div>
            ) : (
              <div className="space-y-2">
                {unused.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between p-3 rounded-lg border bg-card/40"
                  >
                    <code className="text-sm font-mono tracking-wider">{c.code}</code>
                    <div className="flex items-center gap-1">
                      <button type="button"
                        onClick={() => copyCode(c.code)}
                        className="size-8 flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
                      >
                        <CopySimpleIcon className="size-4" />
                      </button>
                      <button type="button"
                        onClick={() => shareCode(c.code)}
                        className="size-8 flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
                      >
                        <ShareNetworkIcon className="size-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {used.length > 0 && (
            <div className="space-y-4">
              <h2 className="text-sm font-semibold">Used ({used.length})</h2>
              <div className="space-y-2">
                {used.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between p-3 rounded-lg border bg-muted/30"
                  >
                    <div className="flex items-center gap-2">
                      <CheckIcon className="size-3.5 text-muted-foreground" weight="regular" />
                      <code className="text-sm font-mono tracking-wider text-muted-foreground line-through">
                        {c.code}
                      </code>
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {c.used_by_email || "Used"}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
